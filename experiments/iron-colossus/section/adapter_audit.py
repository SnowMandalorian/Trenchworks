"""Re-read the adapter halves and all coupons. Optional standard output redirection to a new JSON."""
import argparse, hashlib, json, pathlib, sys
import numpy as np
from audit import audit, inspect, load

def read(path):
    r=json.loads((path/'report.json').read_text());a=audit(path);bad=list(a['invalid']);world=[];extra=[]
    for part in r['parts']:
        _,tri=load(path/part['filename']);world.append(tri+np.array(part['plateToWorldMm']))
    for part in r['extra']:
        data,tri=load(path/part['filename']);q=inspect(tri)
        gate=all(q[k]==0 for k in ('openEdges','highIncidenceEdges','sameDirectionPairs','degenerateFaces','overhangFaces')) and q['signedVolumeMm3']>0 and abs(q['minMm'][2])<1e-5
        dims=np.array(q['maxMm'])-q['minMm'];gate=gate and np.all(dims<=r['usableMm'])
        if not gate or hashlib.sha256(data).hexdigest()!=part['sha256']:bad.append(part['filename'])
        extra.append(dict(file=part['filename'],passed=bool(gate),dimensions=dims.tolist()))
    # Recover horizontal seat/pocket floors from the serialized world triangles,
    # without feeding expected lengths into the calculation.
    tri=np.concatenate(world)
    def floor_at(cx,cy,z):
        horizontal=np.all(np.abs(tri[:,:,2]-z)<1e-4,axis=1)
        candidates=tri[horizontal]
        # Group triangles by exact touching rounded XY vertices, then locate the
        # connected floor whose rectangle encloses the known centre.
        verts=np.round(candidates[:,:,:2],4);sets=[]
        for i,t in enumerate(verts):
            keys=set(map(tuple,t));matches=[j for j,(s,ids) in enumerate(sets) if keys&s]
            group=[i]
            for j in reversed(matches): old,ids=sets.pop(j);keys|=old;group+=ids
            sets.append((keys,group))
        for _,ids in sets:
            v=candidates[ids,:,:2].reshape(-1,2);lo,hi=v.min(axis=0),v.max(axis=0)
            if np.all(lo<=[cx,cy]) and np.all(hi>=[cx,cy]):return (hi-lo).tolist()
        return None
    holes=[]
    for s in r['sourceMeasurements']:
        xy=floor_at(*s['centerXY'],s['socketFloorZ']);ok=xy is not None and np.allclose(xy,s['pocketSizeMm'][:2],atol=5e-5,rtol=0)
        if not ok:bad.append(s['name']+': serialized socket dimensions')
        holes.append(dict(name=s['name'],measuredPocketXY=xy,passed=bool(ok),evidence=s['evidence']))
    key=r['locationKey'];pocketZ=4-key['pocket'][2]
    xy=floor_at(*key['center'],pocketZ);keydims=next(c['dimensions'] for c in extra if c['file'].startswith('loose-location-key'))
    clear=None if xy is None else ((np.array(xy)-keydims[:2])/2).tolist()
    if clear is None or not np.allclose(xy,key['pocket'][:2],atol=5e-5,rtol=0):bad.append('key pocket dimensions')
    return dict(baseAudit=a,extra=extra,measuredPocketFloors=holes,measuredKeyClearancePerSideMm=clear,invalid=bad,passed=not bad,physicalPrintVerified=False)
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('directory',type=pathlib.Path);a=p.parse_args();r=read(a.directory)
    print(json.dumps(r,indent=2,allow_nan=False));sys.exit(0 if r['passed'] else 1)
