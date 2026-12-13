"""Convert fidelity receipts to a numeric CSV and optional private, actual-mesh contact sheet."""
import argparse,csv,json,pathlib
P=pathlib.Path

def main():
    p=argparse.ArgumentParser();p.add_argument('results',type=P);p.add_argument('--gallery',action='store_true')
    args=p.parse_args();rows=[];valid=[]
    for case in json.loads(P(__file__).with_name('cases.json').read_text()):
        base=args.results/case['key'];receipt=base/'receipt.json'
        if not receipt.exists():continue
        r=json.loads(receipt.read_text())
        if r['sourceSha256']!=case['sha256'] or not r['originalUnchanged']:raise ValueError(f"Unverified input for {case['key']}")
        valid.append((case,base,r))
        for c in r['candidates']:
            sharp=c['sharpEdgeMidpointsToPreview'] or {};t=c['topology']
            rows.append(dict(case=case['key'],sourceSha256=case['sha256'],method=c['method'],ratio=c['targetRatio'],originalFaces=r['original']['triangles'],faces=t['triangles'],achievedRatio=c['achievedRatio'],previewSTLBytes=c['previewBytes'],stageSeconds=c['simplificationWallSeconds'],forwardP95mm=c['sourceToPreview']['p95Mm'],reverseP95mm=c['previewToSource']['p95Mm'],forwardSampleMaxMm=c['sourceToPreview']['maxSampleMm'],reverseSampleMaxMm=c['previewToSource']['maxSampleMm'],sharpMidpointSampleMaxMm=sharp.get('maxSampleMm'),bboxEndpointMaxMm=c['maximumAbsBboxEndpointDeltaMm'],originalEdgeIslands=r['original']['edgeConnectedIslands'],edgeIslands=t['edgeConnectedIslands'],originalFanEdges=r['original']['nonmanifoldEdgesIncidentTo3PlusFaces'],fanEdges=t['nonmanifoldEdgesIncidentTo3PlusFaces'],originalBoundaryEdges=r['original']['boundaryEdges'],boundaryEdges=t['boundaryEdges']))
    if not rows:raise SystemExit('no verified receipts')
    with (args.results/'comparison.csv').open('w',newline='') as fp:
        w=csv.DictWriter(fp,fieldnames=rows[0],lineterminator='\n');w.writeheader();w.writerows(rows)
    if args.gallery:
        from PIL import Image,ImageDraw,ImageFont
        n=230;gap=8;rowh=292;margin=22
        im=Image.new('RGB',(margin*2+(n+gap)*4-gap,82+len(valid)*rowh+32),(26,29,34));d=ImageDraw.Draw(im)
        def font(size):
            try:return ImageFont.truetype('DejaVuSans.ttf',size)
            except OSError:return ImageFont.load_default()
        def label(x,y,txt,size=15,color='#dddfe3'):d.text((x,y),txt,font=font(size),fill=color)
        label(margin,10,'Iron Colossus   |   Detail at close range',26);label(margin,47,'Actual original and preview surfaces, same camera and lighting. Columns 2–4 are display LODs, not print masters.',14)
        keys=[('original','Original'),('collapse-0.5','Blender · 50% target'),('collapse-0.15','Blender · 15% target'),('meshopt-0.15','meshoptimizer · 15% target')]
        for i,(case,base,r) in enumerate(valid):
            top=78+i*rowh
            label(margin,top,f"{case['label']}   |   {case['creator']}   |   {r['camera']['spanMm']:g} mm view",16)
            for j,(key,title) in enumerate(keys):
                x=margin+j*(n+gap); im.paste(Image.open(base/(key+'.png')).convert('RGB').resize((n,n)),(x,top+25))
                label(x,top+258,title,14,'#cfd4db')
        label(margin,im.height-27,'Scale is a declared experimental placement scale. Credits and licence sources: cases.json. Private comparison.',13)
        im.save(args.results/'fidelity-contact-sheet.png')
if __name__=='__main__':main()
