"""Cross-platform private fixture driver. Folder may contain original or hash-prefixed STL names."""
import argparse,hashlib,json,pathlib,subprocess
P=pathlib.Path
def digest(path):
    h=hashlib.sha256()
    with path.open('rb') as f:
        for block in iter(lambda:f.read(1<<20),b''):h.update(block)
    return h.hexdigest()
def main():
    p=argparse.ArgumentParser();p.add_argument('--input',nargs='+',required=True,type=P);p.add_argument('--out',type=P,required=True);p.add_argument('--blender',default='blender');p.add_argument('--case',action='append',help='restrict to case key; repeatable');p.add_argument('--pixels',default=230,type=int);a=p.parse_args()
    if a.out.exists():raise SystemExit('choose new private output directory')
    base=P(__file__).resolve().parent; cases=json.loads((base/'cases.json').read_text());all_keys={c['key'] for c in cases}
    if a.case and set(a.case)-all_keys:raise SystemExit('unknown case')
    a.out.mkdir(parents=True);stats=[]
    for c in cases:
        if a.case and c['key'] not in a.case:continue
        files=(f for root in a.input for f in root.glob('*.stl') if f.name in [c['filename'],c['sha256'][:12]+'-'+c['filename']])
        path=next((f for f in files if digest(f)==c['sha256']),None)
        if path is None:stats.append([c['key'],'missing/hash mismatch']);continue
        cmd=[a.blender,'-b','-t','1','--factory-startup','--python-exit-code','2','--python',str(base/'fidelity.py'),'--',str(path),str(a.out/c['key']),'--mm-per-unit',str(c['mmPerUnit']),'--seed','4407','--samples','8192','--pixels',str(a.pixels),'--look-at',*map(str,c['target']),'--eye',*map(str,c['eye']),'--span',str(c['span'])]
        s=subprocess.run(cmd,check=False);stats.append([c['key'],'completed' if s.returncode==0 else f'failed exit {s.returncode}'])
        (a.out/'run.json').write_text(json.dumps(stats,indent=2))
    (a.out/'run.json').write_text(json.dumps(stats,indent=2))
    if any(s!='completed' for _,s in stats):raise SystemExit('incomplete suite: see run.json')
if __name__=='__main__':main()
