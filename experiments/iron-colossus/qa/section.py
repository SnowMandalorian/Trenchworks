"""Replay only the two part circle-gallery-base case. Reads artist assets in place."""
import json
import sys
from pathlib import Path
import numpy as np
from compare import measure


def main(root):
    report = json.loads((root/'report.json').read_text())
    assert report['recipe']['sourceSha256'] == '77099d0aa6571206ba9681894eb67ece6c2d18a7ae7b2e0e7922747025041390'
    assert len(report['parts']) == 2 and report['recipe']['seams'] == [[117], [], []]
    records = []
    for idx, part in enumerate(report['parts'], 1):
        shift = np.array(part['plateToWorldMm'])
        m = measure(root/f'part-{idx:03d}.strict.stl', axis=0, edge=117.-shift[0])
        assert m['sha256'] == part['sha256'] and m['paired'] and not m['degenerate']
        assert m['signedVolume'] > 0 and m['lo'][2] == 0
        assert min(m['lo'][:2]) >= 5.5 and max(m['hi']) <= 250.5
        for key, bound in [('lo', 'min'), ('hi', 'max')]:
            m['world'+bound] = (shift+m[key]).tolist()
            np.testing.assert_allclose(m['world'+bound], part['worldBounds'][bound], rtol=0, atol=.00005)
        records.append(m)
    left, right = records
    gap = right['worldmin'][0] - left['worldmax'][0]
    assert abs(gap) < .00005 and left['signedCap'] > 0
    np.testing.assert_allclose(left['signedCap'], -right['signedCap'], rtol=0, atol=.0001)
    error = sum(m['signedVolume'] for m in records)-report['adapted']['volumeMm3']
    assert abs(error) < .05
    print(json.dumps(dict(parts=records, gap=gap, volumeDelta=error), indent=2))


if __name__ == '__main__':
    if not __debug__:
        raise RuntimeError('Checks require enabled Python assertions')
    main(Path(sys.argv[1]))
