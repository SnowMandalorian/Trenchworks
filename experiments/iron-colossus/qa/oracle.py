"""Independent integration of the clipped surface without constructing any mesh."""
import numpy as np


def expected(source, plane=8.125):
    """Known closed input. Integrate each facet's retained area fraction around an apex on cut."""
    record = np.dtype([('pad', 'V12'), ('vertices', '<f4', (3, 3)), ('attr', 'V2')])
    v = np.fromfile(source, dtype=record, offset=84)['vertices'].astype(float)
    v[:, :, 2] -= plane
    a, b, c = v.transpose(1, 0, 2)
    normal = np.cross(b-a, c-a)
    lo, mid, hi = np.sort(v[:, :, 2], axis=1).T
    assert not np.any((lo == 0) & (hi == 0)), 'Coplanar triangles require a tie policy'
    frac = np.zeros_like(lo)
    frac[lo >= 0] = 1
    i = (lo < 0) & (mid >= 0)
    frac[i] = 1 - lo[i]**2/((hi[i]-lo[i])*(mid[i]-lo[i]))
    j = (mid < 0) & (hi > 0)
    frac[j] = hi[j]**2/((hi[j]-lo[j])*(hi[j]-mid[j]))
    # Coplanar cap contributes zero signed volume; its normal cancels other faces' Z flux.
    return {'signedVolume': float(np.sum((a*normal).sum(axis=1)*frac)/6),
            'signedCap': -float(np.sum(normal[:, 2]*frac)/2)}
