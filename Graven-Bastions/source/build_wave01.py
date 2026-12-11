#!/usr/bin/env python3
"""Build all seven assets; publish release archive only after every gate passes.
Usage: python source/build_wave01.py --repo /path/to/Trenchworks
"""
import argparse, hashlib, json, os, sys, subprocess, zipfile
from pathlib import Path
from PIL import Image, ImageDraw
from release_checks import triangles, planar_face, cap_expected, expected_face, sha256, TOL_AREA, reference_faces
from graven_bastions_engine import write_coupon
from verify_and_render import verify_stl_file
from build_single_asset import ASSET_SPECS
import numpy as np

ROOT=Path(__file__).resolve().parents[1]
NAME='Trenchworks-Neon-Graven-Bastions-Wave-01.1'

def archive(path,source_only):
    exclude={'stl','previews'} if source_only else set()
    with zipfile.ZipFile(path,'w',zipfile.ZIP_DEFLATED,compresslevel=6) as z:
        for p in sorted(ROOT.rglob('*')):
            rel=p.relative_to(ROOT)
            if p.is_file() and not any(k in exclude|{'__pycache__'} for k in rel.parts) and p.suffix not in {'.pyc','.zip'}:
                z.write(p,Path('Graven-Bastions')/rel)

def main():
    ap=argparse.ArgumentParser();ap.add_argument('--repo',required=True,type=Path);ap.add_argument('--output',type=Path,default=ROOT.parent);a=ap.parse_args();a.output.mkdir(parents=True,exist_ok=True)
    for d in ('stl','previews','validation'):(ROOT/d).mkdir(exist_ok=True)
    release=a.output/(NAME+'.zip');source=a.output/(NAME+'-Source.zip')
    # Never leave a stale release archive that appears to represent this run.
    release.unlink(missing_ok=True)
    records=[];errors=[]
    # Official examples must exist before any release is attempted.
    try: refs,refhash=reference_faces(a.repo)
    except Exception as e: refs={};refhash={};errors.append('reference gate: '+repr(e))
    for aid,spec in ASSET_SPECS.items():
        v=ROOT/'validation'/f'{aid}.json';v.unlink(missing_ok=True)
        stl=ROOT/'stl'/f'{spec["slug"]}.stl';stl.unlink(missing_ok=True)
        Path(str(stl)+'.build.json').unlink(missing_ok=True)
        for p in (ROOT/'previews').glob(aid+'-*.png'):p.unlink()
        rec={'id':aid,'name':spec['name'],'tile_shape':spec['shape'],'nozzle_profile':spec['nozzle'],'voxel_spacing_mm':spec['voxel_mm'],'source_path':'source/tiles_wave01.py','stl_path':str(stl.relative_to(ROOT)),'theme':spec['theme'],'release_pass':False,'status':'not built'}
        if refs:
            out=subprocess.run([sys.executable,str(ROOT/'source'/'build_single_asset.py'),aid,str(a.repo)],capture_output=True,text=True)
            (ROOT/'validation'/f'{aid}.log').write_text(out.stdout+'\n'+out.stderr,encoding='utf8');print(out.stdout,out.stderr,flush=True)
            if v.exists():rec['validation']=json.loads(v.read_text());rec['sha256']=rec['validation'].get('sha256');rec['release_pass']=bool(out.returncode==0 and rec['validation'].get('release_pass'))
            rec['status']='pass' if rec['release_pass'] else 'failed';rec['returncode']=out.returncode
        if not rec['release_pass']:errors.append(aid+': '+rec['status'])
        records.append(rec)
    coupon=ROOT/'stl'/'neon-gb-coupon-04mm.stl'
    try:
        write_coupon(coupon);t=triangles(coupon);g=planar_face(t,0).intersection(__import__('shapely').box(-60,.4,60,100));cap=planar_face(t,0,2.3)
        from shapely.geometry import box
        cap=cap.intersection(box(-50,7,-40,18).union(box(40,7,50,18)))
        cross=np.cross(t[:,1]-t[:,0],t[:,2]-t[:,0]);norm=np.linalg.norm(cross,axis=1);v=verify_stl_file(coupon,'Straight')
        geom=float(g.symmetric_difference(expected_face(True)).area);ce=float(cap.symmetric_difference(cap_expected()).area)
        rd=[float(g.symmetric_difference(r).area) for _,_,r in refs.get(True,[])]
        coupon_ok=bool(v['watertight_manifold'] and v['connected_shells']==1 and v['degenerate_triangles']==0 and v['overhang_triangles_gt_45deg']==0 and v['volume_mm3']>0 and geom<=TOL_AREA and ce<=TOL_AREA and rd and max(rd)<=TOL_AREA)
        check=subprocess.run(['node','--experimental-strip-types',str(ROOT/'source'/'verify_official.mjs'),str(a.repo),str(coupon)],capture_output=True,text=True)
        coupon_ok=coupon_ok and check.returncode==0
        c={'official_validator':{'returncode':check.returncode,'stdout':check.stdout,'stderr':check.stderr},'sha256':sha256(coupon),'dimensions_mm':v['dimensions_mm'],'analytic_face_difference_mm2':geom,'socket_cap_difference_mm2':ce,'reference_differences_mm2':rd,'release_pass':coupon_ok,'topology':{k:v[k] for k in ('watertight_manifold','connected_shells','degenerate_triangles','overhang_triangles_gt_45deg')}}
    except Exception as e:c={'release_pass':False,'error':repr(e)}
    if not c['release_pass']:errors.append('coupon gate')
    (ROOT/'validation'/'coupon.json').write_text(json.dumps(c,indent=2))
    if os.environ.get('GRAVEN_WASM_ADAPTER'):errors.append('WASM development backend used; native manifold3d release run required')
    manifest={'collection':'Graven Bastions','wave':'01.1','release_pass':not errors,'assets':records,'coupon':c,'reference_sha256':refhash,'errors':errors}
    (ROOT/'manifest.json').write_text(json.dumps(manifest,indent=2,ensure_ascii=False))
    (ROOT/'HANDOFF.md').write_text('# Graven Bastions 01.1\n\nStatus: '+('release gates passed' if not errors else 'BLOCKED / source checkpoint')+'\n\n'+ '\n'.join('- '+e for e in errors)+'\n\nReproduce with `python source/build_wave01.py --repo /path/to/Trenchworks`. Physical fit and slicer validation remain pending.\n',encoding='utf8')
    (ROOT/'CHANGELOG.md').write_text('# Wave 01.1\n\nAnalytic Manifold chassis, bounded interior SDF, local constrained relaxation, restored recessed structures, 21.5 mm step, nominal 33 mm turret deck, organic relief, continuous clearance and reference seam/socket release gates.\n\nSee manifest for actual pass/fail status.\n',encoding='utf8')
    contact=ROOT/'previews'/'contact-sheet-wave-01.png';contact.unlink(missing_ok=True)
    if not errors:
        im=Image.new('RGB',(1520,4*590),(24,26,30));draw=ImageDraw.Draw(im)
        for i,rec in enumerate(records):
            p=ROOT/'previews'/(rec['id']+'-hero.png');im.paste(Image.open(p).convert('RGB'),((i%2)*760,(i//2)*590))
        im.save(contact);archive(release,False)
    archive(source,True)
    if errors:print('RELEASE BLOCKED:',errors,file=sys.stderr);return 1
    return 0
if __name__=='__main__':sys.exit(main())
