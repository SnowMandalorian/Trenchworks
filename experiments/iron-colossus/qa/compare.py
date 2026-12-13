"""Independent QA of three Colossus jobs. Run with Python 3.11+, psutil, numpy, playwright."""
import argparse, contextlib, functools, hashlib, json, platform, subprocess, sys, threading, time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import numpy as np
import psutil
from oracle import expected

STEEL = "544b594bb2a301407e6cfd22f2571a11a2156e11d82385620f6f50a7fc751c4f"
CUT = {"version": 1, "sourceSha256": STEEL,
       "operations": [{"op": "cut", "normal": [0, 0, 1], "point": [0, 0, 8.125]}]}


def sha(path):
    with path.open('rb') as fd:
        return hashlib.file_digest(fd, 'sha256').hexdigest()


def measure(path, axis=2, edge=8.125):
    """Measure actual file, not kernel record. Oriented pairs require multiplicity exactly two."""
    dtype = np.dtype([('normal', '<f4', 3), ('v', '<f4', (3, 3)), ('attribute', '<u2')])
    with path.open('rb') as fd:
        fd.seek(80)
        n = int.from_bytes(fd.read(4), 'little')
        assert n and path.stat().st_size == 84 + n * 50
        data = np.fromfile(fd, dtype, n)
    assert np.isfinite(data['v']).all() and np.isfinite(data['normal']).all()
    v = data['v'].copy()
    v[v == 0] = 0  # canonicalize signed zeros
    _, ids = np.unique(v.view('V12').ravel(), return_inverse=True)
    ids = ids.astype('uint64').reshape(-1, 3)
    nxt = np.roll(ids, -1, axis=1)
    key = ((np.minimum(ids, nxt) << 32) | np.maximum(ids, nxt)).ravel()
    direction = (ids < nxt).ravel()
    order = key.argsort()
    k = key[order]
    good = (len(k) % 2 == 0 and (k[::2] == k[1::2]).all() and
            (k[1:-1:2] != k[2::2]).all() and (direction[order[::2]] != direction[order[1::2]]).all())
    a, b, c = v.astype('float64').transpose(1, 0, 2)
    normals = np.cross(b-a, c-a)
    cap = (np.abs(v[:, :, axis].astype('float64') - edge) <= .00005).all(axis=1)
    return dict(sha256=sha(path), facets=n, lo=v.min((0, 1)).tolist(), hi=v.max((0, 1)).tolist(),
                degenerate=int((normals == 0).all(axis=1).sum()), paired=bool(good),
                signedVolume=float((normals*a).sum()/6), signedCap=float(normals[cap, axis].sum()/2))


def local(cmd, artifact, name, out):
    started = time.perf_counter()
    peak = 0
    with (out/(name+'.log')).open('xb') as fd, subprocess.Popen(
            cmd, stdout=fd, stderr=subprocess.STDOUT) as proc:
        root = psutil.Process(proc.pid)
        while proc.poll() is None:
            with contextlib.suppress(psutil.NoSuchProcess):
                peak = max(peak, sum(p.memory_info().rss for p in [root, *root.children(recursive=True)]))
            time.sleep(.010)
    log = (out/(name+'.log')).read_text(errors='replace').lower()
    result = dict(code=proc.returncode, seconds=round(time.perf_counter()-started, 3),
                  sampledTreeMiB=round(peak/2**20, 1), published=artifact.exists())
    print(name, result, flush=True)
    return result, log


def cli(args, engine):
    out = args.output
    target = out/('native.stl' if engine == 'native' else 'blender')
    mesh = target if engine == 'native' else target/'candidate.stl'
    receipts = {}
    for test, phrase in [('mismatch', 'mismatch'), ('timeout', 'time'), ('retry', ''), ('clobber', 'exist')]:
        job = out/('wrong.json' if test == 'mismatch' else 'cut.json')
        cmd = ([args.python, args.native, args.source, job, target] if engine == 'native' else
               [sys.executable, args.runner, job, args.source, target, '--blender', args.blender])
        cmd += ['--timeout', '0.15' if test == 'timeout' else '90']
        r, log = local(cmd, target, engine+'-'+test, out)
        receipts[test] = r
        assert (r['code'] != 0) == bool(phrase) and phrase in log, log[-500:]
        assert r['published'] == (test in ['retry', 'clobber'])
        if test == 'retry':
            receipts['file'] = measure(mesh)
        if test == 'clobber':
            assert sha(mesh) == receipts['file']['sha256']
    return receipts


def web(args):
    from playwright.sync_api import sync_playwright
    handler = functools.partial(SimpleHTTPRequestHandler, directory=str(args.dist))
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=args.chromium)
        try:
            page = browser.new_page()
            page.goto(f'http://127.0.0.1:{server.server_port}/')
            page.locator('#source').set_input_files(args.source)
            results = {'version': browser.version}
            for case in ['mismatch', 'cancel', 'retry', 'mismatchAgain']:
                job = args.output/('wrong.json' if case.startswith('mismatch') else 'cut.json')
                page.fill('#recipe', job.read_text())
                start = time.perf_counter()
                page.click('#run')
                if case == 'cancel':
                    page.keyboard.press('Escape')
                page.wait_for_function("()=>!document.getElementById('run').disabled", timeout=90000)
                status = page.inner_text('#status')
                print(case, status[:120], flush=True)
                results[case] = dict(seconds=round(time.perf_counter()-start, 3),
                                     published=page.locator('#out').is_visible())
                assert results[case]['published'] == (case == 'retry')
                if case == 'retry':
                    receipt = json.loads(page.inner_text('#report'))
                    assert receipt['qualification'] == 'unqualified-working-copy'
                    assert receipt['input']['sha256'] == STEEL
                    with page.expect_download() as dl:
                        page.click('#out')
                    dest = args.output/'browser.stl'
                    dl.value.save_as(dest)
                    results['file'] = measure(dest)
                    assert results['file']['sha256'] == receipt['result']['sha256']
                else:
                    assert ('Cancelled' if case == 'cancel' else 'hash mismatch') in status
            return results
        finally:
            browser.close()
            server.shutdown()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    for option in ['python', 'native', 'runner', 'blender', 'dist', 'chromium']:
        parser.add_argument('--'+option, required=True, type=Path)
    args = parser.parse_args()
    assert __debug__ and sha(args.source) == STEEL
    args.output.mkdir()
    (args.output/'cut.json').write_text(json.dumps(CUT))
    (args.output/'wrong.json').write_text(json.dumps(dict(CUT, sourceSha256='0'*64)))
    summary = dict(source=measure(args.source), expected=expected(args.source), platform=platform.platform(), python=platform.python_version(),
                   numpy=np.__version__, psutil=psutil.__version__)
    for engine in ['native', 'blender', 'browser']:
        summary[engine] = web(args) if engine == 'browser' else cli(args, engine)
        assert sha(args.source) == STEEL
        (args.output/'summary.json').write_text(json.dumps(summary, indent=2)+'\n')
        f = summary[engine]['file']
        print(f, flush=True)
        assert f['paired'] and not f['degenerate'] and abs(f['lo'][2] - 8.125) <= .00005 and f['signedCap'] < 0
        assert 0 < f['signedVolume'] < summary['source']['signedVolume']
        for field in ['lo', 'hi', 'signedVolume', 'signedCap']:
            np.testing.assert_allclose(f[field], summary["expected"][field] if field in summary["expected"] else summary["native"]["file"][field], atol=.0001, rtol=1e-6)


if __name__ == '__main__':
    if not __debug__:
        raise RuntimeError('Checks require enabled Python assertions')
    main()
