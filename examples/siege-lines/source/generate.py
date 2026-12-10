"""Original Siege Lines implicit sculpts; Python + numpy, scikit-image, trimesh.
All dimensions mm, Z-up. Run python source/generate.py."""
from pathlib import Path
import math,json,hashlib,argparse
import numpy as np
from skimage.measure import marching_cubes
import trimesh
ROOT=Path(__file__).resolve().parents[1]
class Sculpt:
 def __init__(self,size,seed,fine=False):
  self.h=.20 if fine else .22;self.fine=fine;self.rng=np.random.default_rng(seed)
  w,d,H=size;self.axes=[np.arange(-w/2-1,w/2+1+self.h,self.h,dtype=np.float32),np.arange(-d/2-1,d/2+1+self.h,self.h,dtype=np.float32),np.arange(-1,H+1+self.h,self.h,dtype=np.float32)]
  self.field=np.full(tuple(len(a) for a in self.axes),4,dtype=np.float32)
 def stamp(self,c,b,fn,cut=False,angle=0,blend=0):
  sl=tuple(slice(np.searchsorted(a,ci-bi-1),np.searchsorted(a,ci+bi+1,'right')) for a,ci,bi in zip(self.axes,c,b))
  x,y,z=np.ix_(*(a[s]-ci for a,s,ci in zip(self.axes,sl,c)))
  if angle:
   co,si=np.cos(angle),np.sin(angle);x,y=co*x+si*y,-si*x+co*y
  v=fn(x,y,z);t=self.field[sl]
  if cut:np.maximum(t,-v,out=t)
  elif blend:
   k=np.maximum(blend-np.abs(t-v),0)/blend;t[:]=np.minimum(t,v)-k*k*blend*.25
  else:np.minimum(t,v,out=t)
 def box(self,c,size,r=.35,angle=0,cut=False):
  a,b,h=np.array(size)/2;r=min(r,a,b,h)*.99
  def f(x,y,z):
   X=np.abs(x)-a+r;Y=np.abs(y)-b+r;Z=np.abs(z)-h+r
   return np.sqrt(np.maximum(X,0)**2+np.maximum(Y,0)**2+np.maximum(Z,0)**2)+np.minimum(np.maximum(np.maximum(X,Y),Z),0)-r
  q=math.hypot(a,b) if angle else a;p=math.hypot(a,b) if angle else b;self.stamp(c,(q,p,h),f,cut,angle)
 def rock(self,c,size,angle=0,p=2.8,rough=.18,blend=.13):
  a,b,h=np.array(size)/2;ph=self.rng.uniform(0,6.28)
  def f(x,y,z):
   u=x/a;v=y/b;t=z/h;n=np.sin(6*u+3*v+ph)*np.cos(4*t-2*v)+.5*np.sin(9*v-3*t+ph)
   return ((np.abs(u)**p+np.abs(v)**p+np.abs(t)**p)**(1/p)-1)*min(a,b,h)+rough*n
  self.stamp(c,(math.hypot(a,b)+rough*3,math.hypot(a,b)+rough*3,h+rough*3),f,angle=angle,blend=blend)
 def cyl(self,c,r,h,axis='z',cut=False,bevel=.35):
  bevel=min(bevel,r*.8,h*.45)
  def f(x,y,z):
   if axis=='x':x,y,z=y,z,x
   elif axis=='y':x,y,z=x,z,y
   q=np.sqrt(x*x+y*y)-r+bevel;w=np.abs(z)-h/2+bevel
   return np.sqrt(np.maximum(q,0)**2+np.maximum(w,0)**2)+np.minimum(np.maximum(q,w),0)-bevel
  b=[r,r,r];b['xyz'.index(axis)]=h/2;self.stamp(c,b,f,cut)
 def rod(self,a,b,r,cut=False):
  a=np.array(a);b=np.array(b);v=b-a;c=(a+b)/2;L=np.linalg.norm(v);v=v/L
  def f(x,y,z):
   t=np.clip(x*v[0]+y*v[1]+z*v[2],-L/2,L/2);return np.sqrt((x-t*v[0])**2+(y-t*v[1])**2+(z-t*v[2])**2)-r
  self.stamp(c,np.abs(b-a)/2+r,f,cut)
 def pad(self,w,d,h=1.7):
  a=w/2;b=d/2
  def f(x,y,z):
   u=x/a;v=y/b;rad=(np.abs(u)**3.2+np.abs(v)**3.2)**(1/3.2);edge=(rad-1)*min(a,b)+.35*np.sin(10*u+5*v)*np.cos(7*v);top=z-(h-.30*rad**2+.22*np.sin(7*u+4*v)*np.cos(8*v-3*u)+.16*np.sin(24*u+9*v)*np.sin(19*v-8*u)+.11*np.cos(36*u-11*v)*np.cos(29*v+7*u));return np.maximum(edge+np.maximum(z-h*.5,0)*.55,top)
  self.stamp((0,0,0),(a+1,b+1,h+1),f)
 def bag(self,c,L=11,W=6.6,H=4.6,angle=0):
  a,b,h=L/2,W/2,H/2;ph=self.rng.uniform(0,6.28);skew=self.rng.uniform(-.09,.09)
  def f(x,y,z):
   u=x/a;v=y/b;t=z/h;v=(v+skew*u+.035*np.sin(4*u+ph))/np.maximum(.5,1-.17*np.abs(u)**5);t=t/np.maximum(.5,1-.16*u*u)
   q=(np.abs(u)**3.4+np.abs(v)**3+np.abs(t)**2.6)**(1/3.)-1
   wrinkle=.23*np.sin(10*u+2.3*v+ph)*np.exp(-((np.abs(u)-.72)/.32)**2)+.12*np.sin(8*v+5*u+ph)
   if self.fine:wrinkle+=.10*np.sin(21*u+6*v+ph)*np.exp(-((np.abs(u)-.75)/.4)**2)
   welt=.22*np.exp(-((t-.03*np.sin(5*u+ph))/.15)**2)*np.clip(np.abs(v)*1.5,0,1)
   return q*min(a,b,h)+wrinkle-welt
  self.stamp(c,(math.hypot(a,b)+1,math.hypot(a,b)+1,h+1),f,angle=angle,blend=.12)
 def plank(self,c,L,W,T,angle=0,vertical=False,broken=False):
  ph=self.rng.uniform(0,6.28);a,b,h=L/2,W/2,T/2
  def f(x,y,z):
   if vertical:x,y,z=z,x,y
   u=x/a;v=y/b;edge=np.abs(y)-b+.14*np.sin(4*u+ph)+.10*np.sin(11*u+ph);end=np.abs(x)-a+.12*np.sin(7*v+ph)
   if broken:end=np.maximum(-x-a,x-a+1.4*(.5+.5*np.sin(8*v+ph))+.55*(.5+.5*np.sin(17*v)))
   grain=.27*(.5+.5*np.sin(8*v+1.*np.sin(3*u+ph)))**4
   if self.fine:grain+=.12*(.5+.5*np.sin(19*v+1.6*np.sin(5*u+ph)))**6
   top=np.abs(z)-h+grain+.07*np.sin(5*u+ph);return np.maximum(np.maximum(edge,end),top)
  ext=(b+1,h+1,a+1) if vertical else (math.hypot(a,b)+1,math.hypot(a,b)+1,h+1);self.stamp(c,ext,f,angle=angle,blend=.08)
 def bolt(self,x,y,z,axis='y'):self.cyl((x,y,z),.8 if not self.fine else .63,.95,axis,bevel=.12)
 def barrel(self,x,y,z,r=4,H=10):
  self.cyl((x,y,z+H/2),r,H,bevel=.55)
  for t in [.13,.49,.86]:self.cyl((x,y,z+H*t),r+.40,1.05,bevel=.20)
  self.cyl((x,y,z+H-.15),r-.35,.65,bevel=.18);self.cyl((x,y,z+H+.05),r-1,.36,cut=True,bevel=.12);self.cyl((x+r*.45,y,z+H+.08),.95,.75,bevel=.15)
 def crate(self,x,y,z,L=12,W=8,H=7,opened=False,angle=0):
  self.box((x,y,z+H/2),(L,W,H),.55,angle);co,si=math.cos(angle),math.sin(angle)
  def pos(u,v,h):return(x+u*co-v*si,y+u*si+v*co,z+h)
  for u in [-L*.36,L*.36]:
   self.box(pos(u,0,H/2),(1.65,W+.8,H+.2),.23,angle);self.box(pos(u,0,H-.1),(1.65,W+.8,1.05),.25,angle)
  for v in [-W/2,W/2]:
   for j in [H*.30,H*.65]:self.box(pos(0,v,j),(L-1,.75,.7),.18,angle,cut=True)
   for u in [-L*.36,L*.36]:self.rock(pos(u,v*1.04,H*.75),(1.4,1.3,1.4),rough=.03)
  if opened:
   self.box(pos(0,0,H-.45),(L-2.5,W-2.5,3.4),.5,angle,cut=True)
   for u in np.linspace(-L*.26,L*.26,3):self.box(pos(u,0,H-1.5),(1.7,W-2.7,2.5),.45,angle)
  else:
   self.box(pos(0,0,H-.01),(L+.4,W+.3,.75),.3,angle)
   for v in [-W*.18,W*.18]:self.box(pos(0,v,H+.30),(L-1,.75,.65),.18,angle,cut=True)
 def mesh(self):
  self.field=np.maximum(self.field,-self.axes[2][None,None,:]);
  for dim in range(3):
   a=[slice(None)]*3;a[dim]=0;self.field[tuple(a)]=4;a[dim]=-1;self.field[tuple(a)]=4
  for level in [-.013,-.029,-.041,-.057,-.071,-.087,-.101,-.117]:
   v,f,_,_=marching_cubes(self.field,level,spacing=(self.h,)*3,allow_degenerate=False,gradient_direction='ascent');v+=np.array([a[0] for a in self.axes]);m=trimesh.Trimesh(v,f,process=True);m.fix_normals()
   parts=sorted(m.split(only_watertight=False),key=lambda q:q.volume,reverse=True)
   if any(q.volume>2.0 for q in parts[1:]):continue
   self.removed_islands=len(parts)-1;m=parts[0]
   m.apply_translation([-m.bounds[:,0].mean(),-m.bounds[:,1].mean(),-m.bounds[0,2]])
   # Verify binary STL roundtrip and use a slightly different iso threshold if tiny facets collapse.
   import io
   m=trimesh.load_mesh(io.BytesIO(m.export(file_type='stl')),file_type='stl',process=True)
   if m.is_watertight and m.is_winding_consistent and m.volume>0 and len(m.faces)<=180000 and min(m.area_faces)>1e-10 and len(m.split(only_watertight=False))==1:
    self.iso_level=level;return m
  raise ValueError('No valid iso-surface within tolerances')

def parapet(s):
 s.pad(42,15)
 for row,n in enumerate([4,3,2]):
  for i in range(n):s.bag(((i-(n-1)/2)*9.5,.35*s.rng.normal(),2.5+row*3.5),11,7.4,4.8,s.rng.uniform(-.12,.12))
 s.bag((15,3.3,2.7),10,6.6,4.4,.34);s.bag((-16,-3.4,2.5),9.5,6.4,4.4,-.45)
def breach(s):
 s.pad(39,21)
 for x,y,z,a in [(-13,1,2.5,.2),(-4,1,2.7,-.1),(6,1,2.5,.1),(14,1,2.5,-.15),(-10,1,5.9,.15),(-2,2,5.4,-.35),(-12,1,9,.0),(8,-5,2.6,.8),(0,-5,2.8,-.5),(13,-3,3.7,.3)]:s.bag((x,y,z),10.4,6.7,4.6,a)
 for i in range(7):s.rock((s.rng.uniform(-6,14),s.rng.uniform(-8,5),1.4),(s.rng.uniform(2,4),2.3,2),rough=.12)
 s.plank((2,-6,1.7),15,3.1,1.8,.27,broken=True)
def corner(s):
 s.pad(29,29)
 for row in range(2):
  for x in [-8,1,9]:s.bag((x,8,2.5+row*3.5),10,7,4.6,.08*(x%3))
  for y in [-9,0]:s.bag((-8,y,2.5+row*3.5),10.5,7,4.7,math.pi/2+.04)
 s.bag((-8,7,9.1),10,7,4.6,.75);s.bag((1,8,9.0),10,7,4.6,.05)
 for x,y in [(-11,-6),(-11,5),(7,11)]:s.plank((x,y,4),8,2.7,3.0,vertical=True)
def revetment(s):
 s.pad(31,9);s.box((0,1.2,5.5),(29,3,10),.4)
 for i,x in enumerate(np.linspace(-13,13,8)):
  h=[15,16,14,10,12,16,17,14][i];s.plank((x,-.4,h/2),h,4,3.1,vertical=True,broken=i in [2,3,4,7])
 for x in [-10,9]:
  s.plank((x,-2.,8.3),17,3.2,3.5,vertical=True,broken=True)
  for z in [4,10,14]:s.bolt(x,-3.55,z)
 s.plank((0,-2,4.2),29,3,2.5);s.plank((4,-2.2,11),12,2.8,2.5,broken=True)
def duckboards(s):
 for y in [-6,6]:s.box((0,y,.75),(27,2.6,1.7),.26)
 for i,x in enumerate(np.arange(-12,13,3.6)):
  L=[18,18,17,14,18,16,18][i];s.plank((x,-(18-L)/2,2.0),L,2.75,2.,math.pi/2+.035*s.rng.normal(),broken=i in [2,3,5])
  for y in [-6,6]:
   if abs(y+(18-L)/2)<L/2-1:s.cyl((x,y,2.82),.62,.65,bevel=.12)
 s.plank((4.4,-4,2.9),9,2.6,1.7,.08,broken=True)
def dugout(s):
 s.pad(25,15);s.box((0,2.4,11),(23,8,21),.7)
 for x in [-9.4,9.4]:
  s.plank((x,-2.1,11),22,3.9,4.0,vertical=True)
  for z in [5,12,19]:s.bolt(x,-4.,z)
 s.box((0,-1.1,9.7),(14,3.2,17.3),.65,cut=True)
 for x in [-5,-1.7,1.7,5]:s.plank((x,.2,9),15.8,3.4,2.8,vertical=True)
 for z in [5.5,13]:s.box((0,-1.1,z),(13.5,1.5,2),.3)
 s.box((0,-1.85,11),(2.1,1.0,3),.4);s.bolt(.2,-2.35,11)
 s.plank((0,-1.8,20.7),24,5.5,4.1,broken=True)
 for x in [-7,2,9]:s.bag((x,2.4,22.1),10,7,4.3,.07)
 for x in [-9,9]:s.rock((x,-4,2.1),(5,5,3.1),rough=.22)
 s.plank((0,-4,1.9),15,4.5,1.8,broken=True)
def ammo(s):
 s.pad(24,23);s.crate(-4,3,1.1,13,9,7,False,.05);s.crate(-4,3,7.85,11,7.5,5.8,True,-.09);s.crate(5,-5,1.1,11,8,6.5,True,.13);s.plank((0,-6,1.65),19,2.8,1.7,.2,broken=True);s.rock((-8,-5,2.25),(5.3,4.3,3.8),angle=.5,rough=.15)
 for x,y in [(-7,-8),(-5,-8),(9,4)]:s.cyl((x,y,1.8),1.05,2.6,bevel=.3)
def rest(s):
 s.pad(23,21);s.crate(-4,4,1.1,12,9,5.7,False,-.08);s.rock((-4,4,8.1),(12.5,6.5,5.0),p=2.5,rough=.18)
 for x in [-7.5,-.8]:s.box((x,4,8.0),(1.55,6.9,5.0),.73)
 for x in [-10,2]:
  s.cyl((x,4,8),1.9,1.2,'x',bevel=.25);s.cyl((x+(-.55 if x<0 else .55),4,8),.85,.7,'x',cut=True,bevel=.15)
 s.rock((5,-4,3.7),(8,6.5,6.7),angle=.2,p=3.4,rough=.17)
 for x in [3,6.6]:s.box((x,-4,3.8),(1.35,7.0,6.7),.65,.2)
 s.rock((5,-6.8,3.7),(4.5,2.8,3.8),rough=.10);s.rock((-6,-5,2.6),(6.3,5.8,3.4),p=2.,rough=.06);s.rock((-6,-5,1.7),(7,6.5,1.5),p=2.5,rough=.04);s.barrel(8,5,1.1,2.7,5.5)
def pump(s):
 s.pad(24,22);s.box((0,0,2.2),(19,15,3.2),.55);s.cyl((-3,0,8),5.7,9,axis='x',bevel=.65)
 for x in [-7.3,1.3]:s.cyl((x,0,8),6.1,1.5,axis='x',bevel=.30)
 s.box((-3,0,5),(11,10,4),.65);s.box((5,0,6),(6.5,10,7.3),.65)
 for y in [-3,0,3]:s.box((5,y,9.4),(6.6,1.15,1.05),.25)
 s.cyl((-3,0,14),2.6,5.5,bevel=.35);s.cyl((-3,0,16.3),3.45,1.4,bevel=.22);s.rod((-3,0,15.7),(-3,-6,15.7),1.9);s.rod((-3,-6,15.7),(-3,-6,3.4),1.9);s.cyl((-3,-6,4.4),2.85,1.5,bevel=.23)
 for y in [-3.5,3.5]:
  for z in [5.2,10.8]:s.bolt(-7.8,y,z,'x')
 for x in [-8,8]:
  for y in [-5,5]:s.cyl((x,y,3.8),.88,.8,bevel=.13)
def pipework(s):
 s.pad(19,24);s.box((0,0,2.9),(15,19,4.4),.5)
 for x in [-4,4]:
  s.rod((x,-7,4.5),(x,-7,12),2);s.rod((x,-7,12),(x,6,12),2);s.rod((x,6,12),(x,6,4.5),2)
  for y in [-6,5]:s.cyl((x,y,12),2.8,1.4,'y',bevel=.28)
  for y in [-7,6]:s.cyl((x,y,5),2.8,1.4,bevel=.25)
 s.rod((-4,0,12),(4,0,12),2.2);s.cyl((0,0,12),3.25,4.6,'x',bevel=.4);s.cyl((0,0,15.5),1.65,4.5,bevel=.25);s.cyl((0,0,18),4,1.7,bevel=.4)
 for a in np.arange(0,2*np.pi,np.pi/3):s.cyl((3.75*np.cos(a),3.75*np.sin(a),18),.83,1.8,bevel=.22)
 s.cyl((0,0,18.7),1.25,1.2,bevel=.25);s.box((0,0,7),(6,4,7),.6)
 for x in [-4,4]:s.box((x,0,7),(2.7,3.8,7),.35)
def stump(s):
 s.pad(25,23)
 def f(x,y,z):
  t=np.arctan2(y,x);rad=np.hypot(x,y);height=16+2*np.sin(5*t+.6)+1.2*np.sin(9*t);r=4.4-.10*z+.40*np.sin(8*t+z*.23)+.22*np.cos(13*t-z*.14)+1.5*np.exp(-np.maximum(z,0)/3);return np.maximum(rad-r,z-height)
 s.stamp((0,0,0),(8,8,21),f)
 for a in [0,.95,2.1,3.2,4,5.1]:
  x,y=np.cos(a),np.sin(a);s.rod((x*2.5,y*2.5,4.2),(x*7.2,y*7.2,1.8),1.7);s.rod((x*7.2,y*7.2,1.8),(x*10,y*9,1.15),.9)
 s.rock((0,0,15.3),(4.5,4.3,4.2),rough=.22,p=2.5)
 for a in [0,1.9,3.8]:s.rod((2*np.cos(a),2*np.sin(a),18),(3.1*np.cos(a),3.1*np.sin(a),14),.48,cut=True)
 for i in range(7):s.rock((s.rng.uniform(-9,9),s.rng.uniform(-8,8),1.4),(3.6,2.8,2.4),rough=.18)
def rubble(s):
 s.pad(29,20)
 for x,y,z,L,W,H,a in [(-6,1,3,15,9,5,.3),(6,3,2.8,11,8,4.5,-.2),(-1,-5,2.5,10,6,4,-.5),(7,-3,3.7,8,5,5,.45),(-10,3,4.2,7,6,6,-.18)]:s.rock((x,y,z),(L,W,H),a,p=3.1,rough=.35)
 for i in range(20):s.rock((s.rng.uniform(-12,12),s.rng.uniform(-8,8),1.4),(s.rng.uniform(2.6,5),s.rng.uniform(2,4),s.rng.uniform(2,3.2)),s.rng.uniform(-2,2),rough=.18)
 s.plank((0,-4,3.0),19,2.9,2,-.32,broken=True);s.rod((-5,2,3),(-12,-2,2),.85);s.rod((5,3,3.7),(10,7,1.7),.85)
def comms(s):
 s.pad(24,23);s.crate(-4,2,1.1,12,10,7,False,.02);s.box((-4,2,10.1),(11.3,7.7,4.7),.6);s.box((-4,-1.9,10.6),(9.7,1.7,4.2),.4)
 for x in [-6.5,-2]:s.cyl((x,-2.8,11),1.65,1.15,'y',bevel=.28)
 for x in [-8,-5,-2,0]:s.cyl((x,-1.,12.4),.68,.85,bevel=.16)
 s.rod((-7,3.3,12.5),(-1,3.3,12.5),1.1)
 for x in [-7,-1]:s.rock((x,3.3,12.5),(3,3,2.5),rough=.07)
 s.barrel(6,4,1.1,3.5,9);s.rod((-2,-2,9),(1,-5,1.9),.83);s.rod((1,-5,1.9),(7,-5,1.9),.83);s.rock((7,-5,3),(5.3,5,4.4),rough=.12)
def corrugated(s):
 s.pad(32,12);s.box((0,1.2,6.3),(30,3.3,11.5),.45)
 def sheet(x,y,z):
  # Deformed sheet with true alternating ridges, diagonal bent crown and a notch.
  center=-.75+.85*np.cos(2*np.pi*x/5.0)+.20*np.sin(.5*x+.7*z)
  top=7.8+1.5*np.sin(.4*x)-2.9*np.exp(-((x-5)/3)**2)
  return np.maximum(np.maximum(np.abs(x)-14.8,np.abs(y-center)-1.2),np.maximum(-z-6.4,z-top))
 s.stamp((0,0,6.3),(16,3.8,10),sheet)
 for x in [-12,10]:
  s.plank((x,-2.1,6.8),14,3.1,3.2,vertical=True,broken=True)
  for z in [3,8,11]:s.bolt(x,-3.6,z)
 s.plank((0,-2.5,3),27,3.2,2.8,broken=True)
 s.plank((6,-2.5,8),13,2.8,2.8,broken=True)
def shrine(s):
 # Blind recessed lancet with stepped buttresses and original sunburst relief.
 s.pad(25,19);s.box((0,1.8,2.3),(22,13,3.4),.55);s.box((0,2,11.3),(19,8,18.4),.65)
 for x in [-8,8]:
  s.box((x,-1.5,8.6),(3.6,5,12),.4);s.box((x,-.6,15.5),(3.5,3.8,5.8),.4);s.rock((x,-.4,19),(3.5,4,4),p=1.3,rough=.1)
 def gable(x,y,z):return np.maximum(np.maximum(np.abs(x)-9.5,np.abs(y)-4),np.maximum(-z-3,z-(7.8-.82*np.abs(x))))
 s.stamp((0,2,20),(11,5,10),gable)
 def lancet(x,y,z):return np.maximum(np.abs(y)-2.5,np.maximum(np.abs(x)-4.8,np.maximum(-z-7,z-(9.2-1.55*np.abs(x)))))
 s.stamp((0,-2,11.8),(6,3,10),lancet,cut=True)
 # inset relief: a central disk and radiating chiselled ribs, all backed by solid stone.
 s.cyl((0,.8,13),2.3,1.5,'y',bevel=.24)
 for a in np.arange(0,2*np.pi,np.pi/4):s.rod((1.7*np.cos(a),.8,13+1.7*np.sin(a)),(3.6*np.cos(a),.8,13+3.6*np.sin(a)),.55)
 s.box((0,-2,4.5),(12,5,2.2),.38);s.rock((-6,-6,2.2),(5,4,3),rough=.2);s.rock((7,-6,1.8),(4,3,2.5),rough=.2)
 for x in [-8,8]:s.box((x,-2.4,10),(3.5,1.2,.75),.18,cut=True)
def stove(s):
 s.pad(22,19);s.box((-2,1,2.2),(12,11,2.7),.45);s.cyl((-2,1,7.2),4.9,10,bevel=.55)
 for z in [3.3,10.8]:s.cyl((-2,1,z),5.2,1.1,bevel=.25)
 s.box((-2,-3.8,6.8),(6.2,1.8,5.4),.55);s.box((-2,-4.75,6.8),(4.3,.9,3.5),.35,cut=True);s.rod((-3.1,-4.6,6.3),(-.9,-4.6,6.3),.65)
 s.cyl((-2,1,12.6),2,3.5,bevel=.25);s.cyl((-2,1,14.4),2.45,1.1,bevel=.25)
 for x,y in [(5,3),(5,-2),(8,1)]:s.rock((x,y,2.2),(4,3.4,3.6),rough=.15,p=3.3)
 s.plank((6,-4,1.8),10,2.6,2,.6,broken=True)
ASSETS=[('sl-parapet','Sapper’s Parapet','defense',(46,19,17),parapet,11,['BERM_TOP']),('sl-breach','The Breach','defense',(44,25,15),breach,12,['BERM_TOP','TRENCH_FLOOR']),('sl-corner','Last Stand Corner','defense',(34,34,15),corner,13,['TRENCH_FLOOR']),('sl-revetment','Splintered Revetment','construction',(35,13,21),revetment,14,['BERM_TOP','TRENCH_FLOOR']),('sl-duckboards','Broken Duckboards','construction',(31,22,7),duckboards,15,['TRENCH_FLOOR']),('sl-dugout','Sapper’s Dugout Portal','construction',(29,19,30),dugout,16,['TRENCH_FLOOR']),('sl-ammo','Quartermaster’s Cache','logistics',(28,27,18),ammo,17,['TRENCH_FLOOR']),('sl-rest','Empty Bedroll Station','occupation',(27,25,16),rest,18,['TRENCH_FLOOR']),('sl-pump','Sump Pump No. 4','industrial',(28,26,22),pump,19,['TRENCH_FLOOR']),('sl-pipework','Pressure Manifold','industrial',(23,28,23),pipework,20,['TRENCH_FLOOR']),('sl-stump','Shattered Ash','destruction',(29,27,23),stump,21,['BERM_TOP','TRENCH_FLOOR']),('sl-rubble','Shellfall Rubble','destruction',(33,24,11),rubble,22,['BERM_TOP','TRENCH_FLOOR']),('sl-comms','Silent Telephone Post','occupation',(28,27,18),comms,23,['TRENCH_FLOOR']),('sl-corrugated','Bent Iron Repair Wall','construction',(36,16,21),corrugated,24,['BERM_TOP','TRENCH_FLOOR']),('sl-shrine','Memorial of the Fallen','gothic',(29,23,31),shrine,25,['TRENCH_FLOOR']),('sl-stove','Cold Field Stove','occupation',(26,23,18),stove,26,['TRENCH_FLOOR'])]
FINE={'sl-parapet','sl-revetment','sl-duckboards','sl-dugout'}
def validate(m):
 area=m.area_faces;bad=(m.face_normals[:,2]<-math.sqrt(.5))&(m.triangles[:,:,2].max(axis=1)>.25)
 return dict(watertight=bool(m.is_watertight),consistent_winding=bool(m.is_winding_consistent),positive_volume=bool(m.volume>0),components=int(len(m.split(only_watertight=False))),degenerate_triangles=int(np.count_nonzero(area<1e-10)),triangles=int(len(m.faces)),volume_mm3=round(float(m.volume),2),dimensions_mm=np.round(m.extents,2).tolist(),bottom_z_mm=round(float(m.bounds[0,2]),5),steep_downward_area_mm2=round(float(area[bad].sum()),2),steep_downward_faces=int(bad.sum()))
def main():
 p=argparse.ArgumentParser();p.add_argument('--only',nargs='*');p.add_argument('--standard-only',action='store_true');a=p.parse_args();records=[]
 for id,name,cat,size,build,seed,zones in ASSETS:
  if a.only and id not in a.only:continue
  rec=dict(id=id,name=name,category=cat,tags=['siege-lines','28-32mm',cat],placement_candidates=zones,seed=seed,source='source/generate.py',orientation='flat underside at Z=0',provenance='Original procedural geometry; no third-party mesh',profiles=[])
  for fine in ([False,True] if id in FINE and not a.standard_only else [False]):
   s=Sculpt(size,seed,fine);build(s);m=s.mesh();suffix='02' if fine else '04';path=ROOT/'stl'/f'{id}-{suffix}.stl';path.parent.mkdir(exist_ok=True);m.export(path);m=trimesh.load_mesh(path,process=True);v=validate(m);print(id,suffix,v,flush=True);rec['profiles'].append(dict(file=str(path.relative_to(ROOT)),nozzle_mm=.2 if fine else .4,geometry_grid_mm=s.h,removed_micro_islands=s.removed_islands,iso_level=s.iso_level,sha256=hashlib.sha256(path.read_bytes()).hexdigest(),validation=v))
  records.append(rec)
 (ROOT/'manifest.json').write_text(json.dumps(records,indent=2))
if __name__=='__main__':main()
