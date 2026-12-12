"""Local process boundary for the experimental Blender 4.x worker. Python 3.10+."""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time


def snapshot(path, dest, expected):
    if not path.is_file():
        raise ValueError("A local file is required")
    digest = hashlib.sha256()
    with path.open('rb') as f, dest.open('xb') as out:
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            out.write(chunk)
            digest.update(chunk)
    actual = digest.hexdigest()
    if actual != expected:
        raise ValueError(f"{dest.name}: SHA-256 mismatch")
    return actual


def no_duplicate(pairs):
    data = {}
    for key, value in pairs:
        if key in data:
            raise ValueError(f"Duplicate key: {key}")
        data[key] = value
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('recipe', type=Path)
    parser.add_argument('source', type=Path)
    parser.add_argument('result', type=Path)
    parser.add_argument('--operand', type=Path)
    parser.add_argument('--blender', default=os.environ.get('BLENDER', 'blender'))
    parser.add_argument('--timeout', type=float, default=300, help='Blender wall seconds')
    parser.add_argument('--threads', type=int, default=2)
    parser.add_argument('--repeat', type=int, default=1,
                        help='Benchmark identical jobs within one fresh Blender process')
    args = parser.parse_args()
    started = time.perf_counter()
    spec = json.loads(args.recipe.read_text('utf-8'), object_pairs_hook=no_duplicate)
    required = {'version', 'sourceSha256', 'operations'}
    if not isinstance(spec, dict) or not required <= spec.keys() or set(spec) - (
            required | {'render', 'inspectOnly'}):
        raise ValueError('Invalid recipe fields')
    if type(spec['version']) is not int or spec['version'] != 1 or not isinstance(spec['operations'], list):
        raise ValueError('Invalid recipe version or operations')
    if not all(type(spec.get(k, False)) is bool for k in ('render', 'inspectOnly')):
        raise ValueError('Expected boolean render/inspectOnly')
    needs_tool = any(op.get('op') in ('union', 'subtract', 'intersect') for op in spec['operations'])
    tools = {op.get('toolSha256') for op in spec['operations']
             if op.get('op') in ('union', 'subtract', 'intersect')}
    if needs_tool != bool(args.operand) or len(tools) > 1:
        raise ValueError('Supply exactly the required operand and hash')
    if args.repeat < 1 or (args.repeat > 1 and spec.get('render')):
        raise ValueError('Repeat is positive; rendering is single-job only')
    if not math.isfinite(args.timeout) or args.timeout <= 0 or args.threads < 1:
        raise ValueError('Invalid timeout or thread count')
    result = args.result.absolute()
    if os.path.lexists(result):
        raise FileExistsError('Refusing to replace an existing destination')
    with tempfile.TemporaryDirectory(prefix='.blender-job-', dir=result.parent) as directory:
        stage = Path(directory)
        out = stage / 'output'
        out.mkdir()
        (stage / 'job.json').write_text(json.dumps(spec, allow_nan=False), encoding='utf-8')
        snapshot(args.source, stage / 'source.stl', spec['sourceSha256'])
        if args.operand:
            snapshot(args.operand, stage / 'operand.stl', tools.pop())
        cmd = [args.blender, '--background', '--factory-startup', '--disable-autoexec',
               '--threads', str(args.threads), '--python-exit-code', '7', '--python',
               str(Path(__file__).resolve().with_name('worker.py')), '--', str(stage), str(args.repeat)]
        launched = time.perf_counter()
        with (stage / 'blender.log').open('wb') as log:
            try:
                subprocess.run(cmd, stdout=log, stderr=subprocess.STDOUT,
                               timeout=args.timeout, check=True, env={**os.environ,
                                  'BLENDER_USER_CONFIG': str(stage / 'config'),
                                  'BLENDER_USER_EXTENSIONS': str(stage / 'extensions')})
            except subprocess.CalledProcessError:
                log.flush()
                print((stage / 'blender.log').read_text('utf-8', errors='replace')[-2048:],
                      file=sys.stderr)
                raise
        ended = time.perf_counter()
        rec = out / 'receipt.json'
        receipt = json.loads(rec.read_text('utf-8'))
        receipt.update(blenderWallSec=ended-launched, wallWithStagingSec=ended-started,
                       threads=args.threads)
        rec.write_text(json.dumps(receipt, indent=2, allow_nan=False), encoding='utf-8')
        if os.path.lexists(result):
            raise FileExistsError('Destination appeared while running')
        out.rename(result)
        print(result / 'receipt.json')


if __name__ == '__main__':
    try:
        main()
    except (Exception, KeyboardInterrupt) as exc:
        print(type(exc).__name__, str(exc), file=sys.stderr)
        sys.exit(1)
