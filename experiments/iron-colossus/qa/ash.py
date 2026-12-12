"""Read-only postflight on actual outputs. No meshing kernel is imported or executed."""
import csv
import json
import sys
from pathlib import Path
import numpy as np
from scipy.spatial import cKDTree
from compare import measure, sha, STEEL
from oracle import expected

TOOL = 'c00c545089a4e1044a6340dfcb79847aaa1a517c87af10079eae23b857f7dde7'
BUDDHA = 'de75f3aa58ed3da3e27884cd96671ef172c98ce26f1b78510c4f3dda88e91e72'
LANES = ('native', 'browser', 'blender')


def load(path):
    return json.loads(path.read_text())


def csv_check(path):
    with path.open(encoding='utf-8-sig', newline='') as f:
        rows = list(csv.DictReader(f))
    meshes = [d for d in rows if d['triangles']]
    for d in meshes:
        assert sum(int(d['plane_'+field]) for field in ('left', 'right', 'crossing_or_touching')) == int(d['triangles'])
    assert len({d['sha256'] for d in meshes}) == len(meshes)
    assert BUDDHA in {d['sha256'] for d in meshes if d['id'] == 'BA-272'}
    return dict(rows=len(rows), meshes=len(meshes), ids=len(set(d['id'] for d in meshes)),
                triangles=sum(int(d['triangles']) for d in meshes),
                crossingOrTouching=sum(int(d['plane_crossing_or_touching']) for d in meshes),
                skippedComponents=sum(not d['connected_components'] for d in meshes),
                trianglesWithoutComponentCounts=sum(int(d['triangles']) for d in meshes if not d['connected_components']))


def controls(source, box):
    a, b = measure(source), measure(box)
    assert a['sha256'] == STEEL and b['sha256'] == TOOL
    assert a['paired'] and b['paired'] and not a['degenerate'] and not b['degenerate']
    assert b['lo'] == [-90, -50, 8.125] and b['hi'] == [90, 50, 52] and b['facets'] == 12
    assert b['signedVolume'] == 180*100*(52-8.125)
    clip = expected(source)
    bottom = a['signedVolume']-clip['signedVolume']
    # Only the box underside crosses A. Subtraction exposes an upward cap.
    return dict(intersect=clip, subtract=dict(signedVolume=bottom, signedCap=-clip['signedCap']),
                union=dict(signedVolume=b['signedVolume']+bottom, signedCap=-18000-clip['signedCap']))


def booleans(root, source):
    common = root/'common'
    target = controls(source, common/'cap-box.stl')
    reports = [json.loads(l)['receipt'] for l in (root/'browser/report.jsonl').read_text().splitlines()
               if 'receipt' in json.loads(l)]
    results = {}
    for lane in LANES:
        folder = root/lane
        results[lane] = {}
        for op, reference in target.items():
            spec = load(common/(op+'.json'))
            assert spec == dict(version=1, sourceSha256=STEEL, operations=[dict(op=op, toolSha256=TOOL)])
            path = folder/(op+'.stl')
            if lane == 'browser':
                r, = [row for row in reports if row['recipe'] == spec]
                assert r['input']['sha256'] == STEEL and r['tool']['sha256'] == TOOL
                output_hash = r['result']['sha256']
            elif lane == 'native':
                r = load(folder/(op+'.json'))
                assert r['source']['sha256'] == STEEL and r['tool']['sha256'] == TOOL
                assert [d['operation'] for d in r['steps']] == spec['operations']
                output_hash = r['output']['sha256']
            else:
                trial = load(folder/op/'trial.json')
                assert trial['job'] == spec and trial['toolPreserved'] and trial['sourcePreserved']
                path = folder/op/'candidate/candidate.stl'
                if trial['returncode']:
                    assert not path.exists() and not trial['outputExists']
                    assert '"zeroArea": 1' in trial['error'][0]
                    results[lane][op] = dict(released=False, reason='one zero-area face reported')
                    continue
                output_hash = load(path.parent/'receipt.json')['export']['sha256']
            m = measure(path)
            assert m['sha256'] == output_hash and m['paired'] and not m['degenerate']
            for key in reference:
                assert abs(m[key]-reference[key]) < .0001, (lane, op, key, m[key], reference[key])
            results[lane][op] = dict(released=True, **m)
        if all(m['released'] for m in results[lane].values()):
            v = {op: m['signedVolume'] for op, m in results[lane].items()}
            residual = v['union']-v['subtract']-789750
            assert abs(residual) < .0001
            results[lane]['unionMinusSubtractionMinusBox'] = residual
            difference = (target['subtract']['signedVolume'] + target['intersect']['signedVolume']
                          - v['subtract'] - v['intersect'])
            results[lane]['sourceMinusDifferenceMinusIntersection'] = difference
            results[lane]['withinAbsolute1eMinus6Mm3'] = abs(difference) <= 1e-6
    return dict(expected=target, lanes=results)


def vertices(path):
    return np.fromfile(path, dtype=[('pad','V12'), ('v','<f4',(3,3)), ('attr','V2')], offset=84)['v'].reshape(-1,3)


def canonical(idx):
    # Cyclically rotate each triangle so smallest ID comes first; DO NOT reverse winding.
    t = idx.reshape(-1,3)
    t = np.take_along_axis(t,(t.argmin(axis=1)[:,None]+np.arange(3))%3,axis=1)
    return t[np.lexsort(t.T[::-1])]


def shrine(root):
    source = root/'ba/cosmic-buddha.stl'
    assert sha(source) == BUDDHA
    spec = load(root/'common/ba272-shrine-transform.json')
    assert spec['sourceSha256'] == BUDDHA
    op, = spec['operations']
    assert op['op'] == 'transform'
    matrix = np.array(op['matrix']).reshape(4,4)
    assert np.array_equal(matrix[:3,:3], np.eye(3)*.03) and np.array_equal(matrix[3], [0,0,0,1])
    original, indices = np.unique(vertices(source), axis=0, return_inverse=True)
    target = original.astype(float) @ matrix[:3,:3].T + matrix[:3,3]
    expected_faces = canonical(indices)
    # A single flipped triangle cannot hide behind identical vertices, counts and bounds.
    fault = indices.reshape(-1,3).copy()
    fault[0] = fault[0, ::-1].copy()
    assert not np.array_equal(canonical(fault), expected_faces)
    search = cKDTree(target)
    results = {}
    for lane, file in zip(LANES, ['native/ba272-solid.stl','browser/ba272-shrine.stl',
                                  'blender/ba272-shrine-transform/candidate/candidate.stl']):
        path = root/file
        m = measure(path, edge=0.)
        assert m['paired'] and not m['degenerate'] and m['facets'] == 150000
        verts, idx = np.unique(vertices(path), axis=0, return_inverse=True)
        dist, match = search.query(verts)
        assert len(np.unique(match)) == len(verts) == len(target)
        assert dist.max() < .00001
        same = np.array_equal(canonical(match[idx]), expected_faces)
        assert same
        results[lane] = dict(**m, maxVertexErrorMm=float(dist.max()), sameOrientedFaces=same,
                             minimumVertices=int((verts[:,2] == m['lo'][2]).sum()))
    return results


if __name__ == '__main__':
    if not __debug__:
        raise RuntimeError('Checks require Python assertions')
    folder = Path(sys.argv[1])
    print(json.dumps(dict(csv=csv_check(folder/'source/benchmarks/benchmark_results.csv'),
                          boolean=booleans(folder, Path(sys.argv[2])), shrine=shrine(folder)), indent=2))
