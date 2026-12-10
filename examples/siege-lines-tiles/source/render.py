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
def main():
 records=json.loads((ROOT/'manifest.json').read_text()); W,H=1600,1240
 sheet=Image.new('RGB',(W,H),'#13171c');d=ImageDraw.Draw(sheet);d.text((40,24),'SIEGE LINES / COMPLETE TRENCH TILES',font=ImageFont.truetype(BOLD,42),fill='#eee8dd');d.text((42,80),'120 × 120 mm | actual STL meshes | neutral clay',font=ImageFont.truetype(FONT,24),fill='#b5b8b9')
 for i,r in enumerate(records):
  p=ROOT/r['stl']; preview=ROOT/r['preview'];render([actor(p)],preview,(0,0,22),82,view=(.8,-1.6,2.1),size=(1000,760));render([actor(p)],ROOT/'previews'/(r['id']+'-reverse.png'),(0,0,22),82,view=(-.8,1.6,2.1),size=(1000,760))
  img=Image.open(preview).convert('RGB');img.thumbnail((760,470));x=20+(i%2)*790;y=135+(i//2)*535;sheet.paste(img,(x+(760-img.width)//2,y));d.text((x+16,y+470),r['name'],font=ImageFont.truetype(BOLD,28),fill='#eee8dd');d.text((x+16,y+505),'120 × 120 × %.1f mm | 0.4 mm candidate'%r['validation']['dimensions_mm'][2],font=ImageFont.truetype(FONT,20),fill='#b5b8b9')
 sheet.save(ROOT/'previews'/'contact-sheet.jpg',quality=94)
 actors=[actor(ROOT/rec['stl'],pos=((i%2)*120-60,(i//2)*120-60,0)) for i,rec in enumerate(records)]
 render(actors,ROOT/'previews'/'assembled-board.png',(0,0,24),153,view=(.65,-1.35,2.1),size=(1300,1000))
if __name__=='__main__':main()
