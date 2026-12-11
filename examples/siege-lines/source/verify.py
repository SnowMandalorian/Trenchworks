"""Readback checks for the delivered STL binaries; requires the owner archive or regenerated meshes."""
from pathlib import Path
import json,hashlib,struct
import trimesh,numpy as np
ROOT=Path(__file__).resolve().parents[1]
records=json.loads((ROOT/'manifest.json').read_text());count=0
for r in records:
 for p in r['profiles']:
  path=ROOT/p['file'];b=path.read_bytes();n=struct.unpack_from('<I',b,80)[0];assert len(b)==84+50*n and n<=180000 and len(b)<24*1024**2
  assert hashlib.sha256(b).hexdigest()==p['sha256']
  m=trimesh.load_mesh(path,process=True);assert m.is_watertight and m.is_winding_consistent and m.volume>0 and len(m.split(only_watertight=False))==1
  assert min(m.area_faces)>1e-10 and abs(m.bounds[0,2])<1e-5
  assert np.allclose(m.extents,p['validation']['dimensions_mm'],atol=.011)
  count+=1;print(path.name,'PASS',flush=True)
print(f'{count} files passed')
