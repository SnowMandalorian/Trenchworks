"""Axis-aligned 1.6 mm seating-band check on original STL data. Not a collision or print validator."""
from pathlib import Path
import json
import sys
import hashlib
import numpy as np

root=Path(sys.argv[1])
here=Path(__file__).resolve().parent
doc=json.loads((here/"ash-scene.json").read_text())
seats=json.loads((here/"seats.json").read_text())
results={}
for key,seat in seats.items():
    row=doc["sources"][key]
    files=[p for p in root.rglob("*"+row["filename"]) if p.stat().st_size==row["bytes"] and hashlib.sha256(p.read_bytes()).hexdigest()==row["sha256"]]
    if not files: raise ValueError("No verified STL: "+key)
    src=np.memmap(files[0],mode='r',offset=84,dtype=[("n","<3f4"),("v","<9f4"),("c","<u2")])["v"]
    lower,upper=np.full(2,np.inf),np.full(2,-np.inf)
    for pose in doc["instances"]:
        if pose["asset"]!=key: continue
        m=np.array(pose["recipe"]["operations"][0]["matrix"]).reshape((4,4))
        for start in range(0,len(src),65536):
            tri=src[start:start+65536].reshape((-1,3)).astype(float)@m[:3,:3].T+m[:3,3]
            if tri[:,2].min()<39.9999: raise ValueError("Below mount")
            heights=tri[:,2]-41.6
            band=[tri[heights<=0,:2]]
            other=np.roll(tri.reshape((-1,3,3)),-1,axis=1).reshape((-1,3))
            other_h=other[:,2]-41.6
            cross=(heights<0)&(other_h>0)|(heights>0)&(other_h<0)
            t=heights[cross]/(heights[cross]-other_h[cross])
            band.append(tri[cross,:2]+(other[cross,:2]-tri[cross,:2])*t[:,None])
            b=np.vstack(band)
            if len(b):
                lower=np.minimum(lower,b.min(axis=0))
                upper=np.maximum(upper,b.max(axis=0))
    size=np.array(seat["pocketSizeMm"][:2])
    center=np.array(seat["centerXY"])
    gaps=np.concatenate([lower-(center-size/2),center+size/2-upper])
    results[key]={"seat_mm":size.tolist(),"band_span_mm":(upper-lower).tolist(),
                  "band_center_mm":((upper+lower)/2).tolist(),
                  "gaps_left_front_right_back":gaps.tolist(),
                  "fits_envelope_only":bool(np.min(gaps)>0)}
print(json.dumps(results,indent=2,allow_nan=False))
