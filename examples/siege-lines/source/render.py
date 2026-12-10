"""Render the actual shipped STL geometry using VTK; no concept images."""
from pathlib import Path
import json,math
import numpy as np
import vtk
from PIL import Image,ImageDraw,ImageFont
ROOT=Path(__file__).resolve().parents[1]
FONT='/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
BOLD='/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
def actor(path=None,box=None,pos=(0,0,0),q=0,color=(.71,.68,.64)):
 if path:
  rd=vtk.vtkSTLReader();rd.SetFileName(str(path));rd.Update();src=rd.GetOutputPort()
 else:
  rd=vtk.vtkCubeSource();rd.SetXLength(box[0]);rd.SetYLength(box[1]);rd.SetZLength(box[2]);src=rd.GetOutputPort()
 normals=vtk.vtkPolyDataNormals();normals.SetInputConnection(src);normals.SetFeatureAngle(50);normals.ConsistencyOn();normals.SplittingOn();mapper=vtk.vtkPolyDataMapper();mapper.SetInputConnection(normals.GetOutputPort());a=vtk.vtkActor();a.SetMapper(mapper);a.SetPosition(*pos);a.RotateZ(90*q);p=a.GetProperty();p.SetColor(*color);p.SetAmbient(.24);p.SetDiffuse(.75);p.SetSpecular(.16);p.SetSpecularPower(18);return a
def render(actors,path,focus,scale,view=(1.25,-2,1.35),size=(800,600)):
 r=vtk.vtkRenderer();r.SetBackground(.105,.12,.14);r.SetBackground2(.22,.24,.26);r.GradientBackgroundOn()
 for a in actors:r.AddActor(a)
 cam=r.GetActiveCamera();cam.SetFocalPoint(*focus);cam.SetPosition(*(np.array(focus)+np.array(view)*100));cam.SetViewUp(0,0,1);cam.ParallelProjectionOn();cam.SetParallelScale(scale);r.ResetCameraClippingRange()
 r.AutomaticLightCreationOff()
 for direction,intensity in [((-2,-3,5),.82),((3,-1,2),.42),((0,4,3),.50)]:
  light=vtk.vtkLight();light.SetLightTypeToSceneLight();light.SetPosition(*(np.array(focus)+np.array(direction)*100));light.SetFocalPoint(*focus);light.SetIntensity(intensity);r.AddLight(light)
 w=vtk.vtkRenderWindow();w.SetOffScreenRendering(1);w.SetSize(*size);w.SetMultiSamples(4);w.AddRenderer(r);w.Render()
 im=vtk.vtkWindowToImageFilter();im.SetInput(w);im.Update();wr=vtk.vtkPNGWriter();wr.SetFileName(str(path));wr.SetInputConnection(im.GetOutputPort());wr.Write();w.Finalize()
def contact(records):
 # Same orthographic scale on every card. Clay previews use actual STL geometry.
 W,H=1440,1640;im=Image.new('RGB',(W,H),'#13171c');d=ImageDraw.Draw(im);d.text((44,27),'SIEGE LINES  /  WAVE 01',font=ImageFont.truetype(BOLD,44),fill='#eee8dd');d.text((46,85),'Original trench scenery • actual STL geometry • 28–32 mm scale',font=ImageFont.truetype(FONT,22),fill='#b5b8b9')
 for i,rec in enumerate(records):
  x=24+(i%4)*354;y=132+(i//4)*365;p=rec['profiles'][0];img=Image.open(ROOT/'previews'/f"{rec['id']}-04.png").convert('RGB');img.thumbnail((340,275));im.paste(img,(x+(340-img.width)//2,y));d.text((x+6,y+278),rec['name'],font=ImageFont.truetype(BOLD,17),fill='#eee8dd');d.text((x+6,y+305),' × '.join(f'{a:.1f}' for a in p['validation']['dimensions_mm'])+' mm',font=ImageFont.truetype(FONT,15),fill='#b5b8b9')
 d.text((46,H-35),'Clay previews only. Manufacturing / editor validation remains separate.',font=ImageFont.truetype(FONT,15),fill='#b5b8b9');im.save(ROOT/'previews'/'contact-sheet.jpg',quality=94)
def main():
 records=json.loads((ROOT/'manifest.json').read_text());lookup={x['id']:x for x in records}
 for rec in records:
  for p in rec['profiles']:
   f=ROOT/p['file'];z=p['validation']['dimensions_mm'][2];render([actor(f)],ROOT/'previews'/f'{f.stem}.png',(0,0,z/2),23,size=(720,540))
 contact(records)
 # Dimensional reference compositions, not production tile geometry or export tests.
 scenes=[('01-supply-line',[('sl-parapet',0,43,0,'BERM_TOP'),('sl-revetment',-35,-43,0,'BERM_TOP'),('sl-dugout',-36,-19,0,'TRENCH_FLOOR'),('sl-ammo',0,-16,0,'TRENCH_FLOOR'),('sl-comms',33,-16,0,'TRENCH_FLOOR')]),('02-repair-sector',[('sl-breach',-25,43,0,'BERM_TOP'),('sl-stump',34,43,0,'BERM_TOP'),('sl-rubble',-35,-43,0,'BERM_TOP'),('sl-pump',-35,-16,0,'TRENCH_FLOOR'),('sl-pipework',-4,-15,0,'TRENCH_FLOOR'),('sl-rest',28,-16,0,'TRENCH_FLOOR')])]
 for name,placements in scenes:
  a=[actor(box=(120,120,4),pos=(0,0,2),color=(.39,.38,.36)),actor(box=(120,31,36),pos=(0,44.5,22),color=(.47,.45,.42)),actor(box=(120,31,36),pos=(0,-44.5,22),color=(.47,.45,.42))]
  for y in [-28.7,28.7]:
   for x in range(-54,55,6):a.append(actor(box=(4.7,.5,35.5),pos=(x,y,22),color=(.52,.49,.45)))
  footprints=[]
  for id,x,y,q,zone in placements:
   q=(q+2)%4 if zone=='TRENCH_FLOOR' else q
   p=lookup[id]['profiles'][0];w,d,h=p['validation']['dimensions_mm'];w,d=(d,w) if q%2 else (w,d);z=40 if zone=='BERM_TOP' else 4
   a.append(actor(ROOT/p['file'],pos=(x,y,z),q=q));footprints.append(dict(id=id,x=x,y=y,z=z,q=q,zone=zone,rect=[x-w/2-.15,y-d/2-.15,x+w/2+.15,y+d/2+.15]))
  # Validate default Straight tile rectangular placement bounds and keep-out.
  for i,p in enumerate(footprints):
   x0,y0,x1,y1=p['rect'];assert x0>=-55 and x1<=55 and y0>=-55 and y1<=55,p
   assert ((y0>=29 or y1<=-29) if p['zone']=='BERM_TOP' else y0>=-29 and y1<=29),p
   for o in footprints[:i]:
    X0,Y0,X1,Y1=o['rect'];assert not(x0<X1 and x1>X0 and y0<Y1 and y1>Y0),(p,o)
  # 32mm base reference shown as a disk, only for visual scale.
  src=vtk.vtkCylinderSource();src.SetRadius(16);src.SetHeight(.8);src.SetResolution(96);mp=vtk.vtkPolyDataMapper();mp.SetInputConnection(src.GetOutputPort());disk=vtk.vtkActor();disk.SetMapper(mp);disk.RotateX(90);disk.SetPosition(0,12.6,4.4);disk.GetProperty().SetColor(.31,.34,.36);a.append(disk)
  render(a,ROOT/'examples'/f'{name}.png',(0,0,18),88,view=(.70,1.35,2.7),size=(1200,850));(ROOT/'examples'/f'{name}.json').write_text(json.dumps({'kind':'illustrative placement recipe, not app project file','tile':{'shape':'Straight','size':120,'width':58,'height':36,'step':False,'boards':False},'placements':footprints,'rectangular_fit_check':'pass','scale_disk_mm':32},indent=2))
if __name__=='__main__':main()
