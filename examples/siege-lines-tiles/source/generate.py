"""Siege Lines: full-size straight tiles. Original analytical surface sculpting.
Z-up mm, flat seams, exact socket outline per Trenchworks buildTile.ts.
"""
from pathlib import Path
import math,json,hashlib,io
import numpy as np
import trimesh
from shapely.geometry import Polygon
from shapely import constrained_delaunay_triangles
ROOT=Path(__file__).resolve().parents[1]
PITCH=.5

def axis(a,b): return np.linspace(a,b,round((b-a)/PITCH)+1)
def smooth(t):
 t=np.clip(t,0,1);return t*t*(3-2*t)
def mask(x,y): return smooth((55-np.abs(x))/8)*smooth((55-np.abs(y))/8)
def cap(v):return np.clip(v,0,1)
def band(v,c,w,k=.75):return smooth((w/2-np.abs(v-c))/k)
def rect(x,y,cx,cy,w,d,k=.85):return band(x,cx,w,k)*band(y,cy,d,k)
def earth(x,y,phase):
 return .47*np.sin(.26*x+.43*y+phase)*np.cos(.39*y-.31*x)+.32*np.sin(1.11*x-.49*y+phase)*np.sin(.63*y+.17*x)+.22*np.cos(1.8*x+.9*y)*np.sin(1.5*y-.77*x+phase)
def grain(x,y,p):return (.5+.5*np.sin(2.1*y+.6*np.sin(.24*x+p)+.3*np.cos(.7*x)))**5

def boardfield(x,y,seed,broken=False,shift=0,width=38):
 # Planks span Y, their seams run across the trench. Some partially buried ends.
 idx=np.floor((x+60)/5.4);loc=(x+60)%5.4;center=shift+.6*np.sin(idx*1.4+seed)
 ends=width-1.4*(.5+.5*np.sin(idx*2.8+seed))
 if broken:ends-=9*(np.sin(idx*2.23+seed)>.47);center+=2*np.sin(idx*2)
 board=band(loc,2.7,4.65,.65)*band(y,center,ends,.85)
 texture=.23*grain(y,x,seed)+.12*np.sin(.42*y+idx)
 nails=0
 for cy in [-width/2+4,width/2-4]:nails+=.42*np.exp(-((loc-2.7)/.82)**2-((y-cy-shift)/.88)**2)
 return board*(1.05+texture+nails)
def bagridge(x,y,cy,phase,broken=False):
 # Integral earth-backed sandbag rows: fabric-shaped crests, depressed seams and pinched ends.
 out=np.zeros(np.broadcast_shapes(x.shape,y.shape))
 for row,(dy,w,h) in enumerate([(-3.5,8.5,3.2),(2.1,8.2,4.1)]):
  xx=x+row*5+phase;cell=np.floor(xx/10.8);u=((xx%10.8)-5.4)/5.4;center=cy+dy+.5*np.sin(cell*1.7+phase)
  v=(y-center)/4.3;v=v/(1-.19*np.abs(u)**4+.001)
  p=cap(1-np.abs(u)**4-np.abs(v)**3)**.62
  wrinkle=.24*np.sin(u*14+v*4+phase)*np.exp(-((np.abs(u)-.74)/.34)**2)
  damage=1-.85*np.exp(-((x-11)/12)**2) if broken else 1
  out=np.maximum(out,(h*p+wrinkle*p)*damage)
 return out

def crater(x,y,cx,cy,r):
 d=np.hypot((x-cx)*.95,y-cy);return -3.7*np.exp(-(d/(r*.54))**4)+2.8*np.exp(-((d-r*.86)/(r*.20))**2)*(1+.16*np.sin(3*x+.6*y))
def rubble(x,y,seed,n=24,area=(-47,47,33,52)):
 rng=np.random.default_rng(seed);h=np.zeros(np.broadcast_shapes(x.shape,y.shape))
 for i in range(n):
  cx=rng.uniform(*area[:2]);cy=rng.uniform(*area[2:]);a=rng.uniform(1.5,4);b=rng.uniform(1.4,3);a0=rng.uniform(-3,3);u=(x-cx)*np.cos(a0)+(y-cy)*np.sin(a0);v=-(x-cx)*np.sin(a0)+(y-cy)*np.cos(a0);q=cap(1-(np.abs(u)/a)**2.7-(np.abs(v)/b)**2.7);h=np.maximum(h,rng.uniform(.6,2.9)*q**.65)
 return h

def wallfield(x,z,kind,seed,side):
 # The face is an explicit displacement field into the trench. No undercut is needed.
 p=seed+side*2;rough=.12*np.sin(.8*x+.38*z)*np.cos(.7*z-.27*x)+.07*np.sin(1.8*x+.7*z)
 timber=.9+1.25*band((x+60)%6.0,3,5.25,.65)+.22*(.5+.5*np.sin(2.1*x+.58*np.sin(.3*z+p)))**5
 # Slightly uneven plank tops, missing planks on damage zones, timber cross braces.
 ix=np.floor((x+60)/6);top=37+1.6*np.sin(ix*1.7+p);timber*=smooth((top-z)/1.4)
 posts=2.9*band((x+60+p)%22,11,4.5,1.0)*band(z,22,35,2)
 rails=1.4*band(z,10+.35*np.sin(x*.04+p),3.8,1.0)+1.3*band(z,31,3.4,1.0)
 bolt=0
 for zz in (10,22,31):bolt+=.7*np.exp(-(((x+60+p)%22-11)/1.0)**2-((z-zz)/1.0)**2)
 metal=1.0+1.2*(.5+.5*np.cos(2*np.pi*x/6.5+.15*np.sin(z*.35+p)))+posts*.8
 seams=1.5*band((x+60+p)%27,13.5,2.2,.8)+.9*band(z,19,1.8,.7)
 if kind=='timber': out=timber+posts+rails+bolt
 elif kind=='iron':
  out=metal+seams+bolt;out+=1.8*band(z,29+.16*(x+20),3.2,1.0)*band(x,-25,33,4)
 elif kind=='breach':
  damage=np.exp(-((x-(12 if side>0 else -18))/17)**2)*smooth((z-11)/17)
  out=(timber+posts+rails+bolt)*(1-.93*damage)+damage*(1.2+1.0*np.sin(x*.65+z*.31)**2)
 elif kind=='dugout':
  out=timber+posts+rails+bolt
  if side>0:
   region=band(x,-9,38,2);door=rect(x,z,-9,17,24,24,1.2);frame=rect(x,z,-9,19,33,32,1.3)-rect(x,z,-9,17,26,26,1.3)
   plank=band((x+9+12)%5.1,2.55,4.4,.7);doorrel=door*(1.3+.9*plank+.3*np.sin(2.1*x+.35*np.sin(z*.4)))
   lintel=rect(x,z,-9,32,36,5,1.3);hinges=rect(x,z,-17,13,7,3,1)+rect(x,z,-17,24,7,3,1)
   latch=rect(x,z,-3,19,4,6,1);out=out*(1-region)+doorrel+5.2*frame+4.2*lintel+1.2*hinges+1.4*latch
   for cx in [-22,4]:
    for zz in [8,16,24,31]:out+=1.0*np.exp(-((x-cx)/1.1)**2-((z-zz)/1.1)**2)
  else:out=metal+seams+bolt
 else:raise ValueError(kind)
 return np.maximum(0,out+rough)*smooth((55-np.abs(x))/8)*smooth((z-4)/4)*smooth((40-z)/4)

def topfield(x,y,kind,seed,side):
 yy=side*y;phase=seed*.3+side
 # Protect the wall crown and outer boundary, as well as the 5mm seam strips.
 h=earth(x,y,phase)*1.5+.42*np.sin(x*.19+y*.42)
 if kind=='timber':h+=bagridge(x,yy,39,phase)+rubble(x,yy,seed+side,17,(-49,49,43,52))
 elif kind=='iron':
  h+=bagridge(x,yy,39,phase,side<0)+rubble(x,yy,seed+side,20,(-48,48,43,53));h+=1.7*rect(x,yy,-21,48,33,6)*(.7+.3*np.sin(x*2.1))
 elif kind=='breach':
  h+=.65*bagridge(x,yy,38,phase,True)+rubble(x,yy,seed+side,36,(-49,49,33,53))
  cx=14 if side>0 else -20;h+=crater(x,yy,cx,43,12.8)*1.45
  h*=1-.55*np.exp(-((x-cx)/7)**2-((yy-43)/6)**2)
  # Burned tree stump and roots: irregular profile, carved radial split and bark ribs.
  if side<0:
   dx=x-25;dy=yy-43;theta=np.arctan2(dy,dx);rad=np.hypot(dx,dy);rr=3.5+.45*np.sin(7*theta)+.32*np.sin(11*theta)
   stump=(12.5+1.8*np.sin(3*theta)+.7*np.sin(7*theta))*smooth((rr-rad)/.9)
   stump-=3.4*band(dx,0,1.5,.55)*band(dy,0,7,1)
   for a in [0,1.3,2.5,3.8,5.0]:
    u=dx*np.cos(a)+dy*np.sin(a);v=-dx*np.sin(a)+dy*np.cos(a);stump=np.maximum(stump,2.4*band(v,0,2.6,1)*smooth((9-u)/5)*smooth(u/2))
   h=np.maximum(h,stump)
  for cx,cy,a in [(-23,47,.22),(22,48,-.3),(3,36,.4)]:
   u=(x-cx)*np.cos(a)+(yy-cy)*np.sin(a);v=-(x-cx)*np.sin(a)+(yy-cy)*np.cos(a);h+=2.4*rect(u,v,0,0,19,3.3)*(1+.12*np.sin(u*1.4))
 elif kind=='dugout':
  h+=bagridge(x,yy,39,phase,side<0)
  if side>0:
   # Timber roof and earth-covered shelter integrated with the bank, no unsupported cavity.
   roof=rect(x,yy,-9,43,42,16,2.4);slats=band((x+60)%5.5,2.75,4.7,.7)
   # A raised bombproof shelter, with a sloped crown and individual timber roof courses.
   crown=9.3+4.7*band(yy,43,11,4)+1.0*slats+.22*grain(yy,x,phase)
   h=np.maximum(h,roof*crown)
   for xx in [-28,10]:h=np.maximum(h,rect(x,yy,xx,43,4.7,18,1.2)*(10.7+3.5*band(yy,43,12,4)))
   h+=1.4*rect(x,yy,-9,49,41,3.8,1.1)
  else:h+=rubble(x,yy,seed+side,23,(-48,48,43,52))
 return h*mask(x,y)*smooth((yy-29)/3.5)

class Surface:
 def __init__(self):self.v=[];self.f=[]
 def tri(self,a,b,c):i=len(self.v);self.v.extend([a,b,c]);self.f.append([i,i+1,i+2])
 def grid(self,P):
  n,m=P.shape[:2];off=len(self.v);self.v.extend(P.reshape(-1,3));i,j=np.meshgrid(np.arange(n-1),np.arange(m-1),indexing='ij');a=(i*m+j).ravel()+off;self.f.extend(np.stack([a,a+m,a+1],axis=1));self.f.extend(np.stack([a+1,a+m,a+m+1],axis=1))
 def quad(self,a,b,c,d):self.tri(a,b,c);self.tri(a,c,d)
 def polygon(self,outline,holes,mapper):
  p=Polygon(outline,holes);assert p.is_valid,p
  for t in constrained_delaunay_triangles(p).geoms:
   a,b,c=list(t.exterior.coords)[:3];self.tri(mapper(*a),mapper(*b),mapper(*c))
 def mesh(self):
  m=trimesh.Trimesh(np.asarray(self.v),np.asarray(self.f),process=True);m.fix_normals();return m

def socket(u):
 r=3.15;return [(u+r*math.cos(math.radians(135+i*270/48)),12+r*math.sin(math.radians(135+i*270/48))) for i in range(49)]+[(u,12+r*math.sqrt(2))]

def side(s,outline,map0,map1):
 holes=[socket(u) for u in [-45,45]];s.polygon(outline,holes,map0)
 for h in holes:
  s.polygon(h,[],map1)
  for a,b in zip(h,h[1:]+h[:1]):s.quad(map0(*a),map0(*b),map1(*b),map1(*a))

def build(kind,seed):
 s=Surface();xs=axis(-60,60);ys=axis(-29,29);X,Y=np.meshgrid(xs,ys,indexing='ij');floor=earth(X,Y,seed)*.65
 if kind=='timber':floor+=boardfield(X,Y,seed,width=39)
 elif kind=='iron':floor+=boardfield(X,Y,seed,shift=2,width=34);floor-=.8*band(Y,-22,7)*(.8+.2*np.sin(X*.2));floor+=.55*band(Y,-18,2)
 elif kind=='breach':floor+=boardfield(X,Y,seed,True,width=36);floor+=rubble(X,Y,seed,36,(-47,47,-25,-18))+rubble(X,Y,seed+2,24,(-47,47,17,25))
 elif kind=='dugout':floor+=boardfield(X,Y,seed,shift=-5,width=31);floor+=.95*rect(X,Y,-9,21,32,11)*(.8+.2*np.sin(X*2.1))
 floor=4+floor*mask(X,Y)*smooth((29-np.abs(Y))/3.5);assert floor.min()>1.6
 s.grid(np.stack([X,Y,floor],axis=-1));zs=axis(4,40)
 for sign in [-1,1]:
  Zx,Z=np.meshgrid(xs,zs,indexing='ij');d=wallfield(Zx,Z,kind,seed,sign)
  # Lipschitz-limit outward growth between Z samples; ensures upward/outward slope under 45°.
  for i in range(1,len(zs)):d[:,i]=np.minimum(d[:,i],d[:,i-1]+.42)
  d[:,0]=d[:,-1]=0;assert np.max(d)<12
  s.grid(np.stack([Zx,sign*(29-d),Z],axis=-1))
  yb=axis(29,60)*sign;BX,BY=np.meshgrid(xs,yb,indexing='ij');top=40+topfield(BX,BY,kind,seed,sign)
  s.grid(np.stack([BX,BY,top],axis=-1))
 # X end outline with all vertices on the actual patch boundaries.
 outline=[(-60,.4),(60,.4)]+[(60,40)]+[(float(y),40) for y in axis(29,60)[-2::-1]]+[(29,float(z)) for z in zs[-2::-1]]+[(float(y),4) for y in ys[-2::-1]]+[(-29,float(z)) for z in zs[1:]]+[(float(y),40) for y in -axis(29,60)[1:]]
 for sign in [-1,1]:side(s,outline,lambda u,z:(sign*60,u,z),lambda u,z:(sign*57.7,u,z))
 outlineY=[(-60,.4),(60,.4)]+[(float(x),40) for x in xs[::-1]]
 for sign in [-1,1]:side(s,outlineY,lambda u,z:(u,sign*60,z),lambda u,z:(u,sign*57.7,z))
 a=[(-60,-60,.4),(60,-60,.4),(60,60,.4),(-60,60,.4)];b=[(-59.6,-59.6,0),(59.6,-59.6,0),(59.6,59.6,0),(-59.6,59.6,0)]
 for i in range(4):j=(i+1)%4;s.quad(a[i],a[j],b[j],b[i])
 s.quad(*b)
 m=s.mesh();return m,float(floor.min())

def check(m,path,floor):
 data=path.read_bytes();r=trimesh.load_mesh(io.BytesIO(data),file_type='stl',process=True);assert r.is_watertight and r.is_winding_consistent and r.volume>0 and len(r.split(only_watertight=False))==1, (r.is_watertight,r.is_winding_consistent,len(r.split(only_watertight=False)))
 assert min(r.area_faces)>1e-10;assert np.allclose(r.bounds[:,:2],[[-60,-60],[60,60]]) and r.bounds[0,2]==0
 n=r.face_normals;bad=(n[:,2]<-math.sqrt(.5)-.0002)&np.any(r.triangles[:,:,2]>.0001,axis=1);assert not np.any(bad),(bad.sum(),r.triangles[bad][:3]);return dict(watertight=True,winding=True,components=1,triangles=len(r.faces),minimum_floor_mm=floor,dimensions_mm=r.extents.tolist(),strict_45_degree_downward_faces=int(bad.sum()),volume_mm3=r.volume,sha256=hashlib.sha256(data).hexdigest())

def main():
 import argparse
 parser=argparse.ArgumentParser();parser.add_argument('--only',choices=['timber','iron','breach','dugout']);args=parser.parse_args()
 records=[]
 for id,name,kind,seed in [('sl-tile-timber','The Sapper’s Line','timber',11),('sl-tile-iron','The Iron Drain','iron',24),('sl-tile-breach','Shellfall Passage','breach',37),('sl-tile-dugout','The Dugout Watch','dugout',49)]:
  if args.only and kind!=args.only:continue
  print('building',name,flush=True);m,f=build(kind,seed);path=ROOT/'stl'/f'{id}.stl';m.export(path);v=check(m,path,f);print(v,flush=True);records.append(dict(id=id,name=name,shape='Straight',seed=seed,kind=kind,footprint_mm=[120,120],nominal_floor_mm=4,opening_mm=58,wall_height_mm=36,profile='0.4mm-oriented; 0.2mm untested',stl='stl/'+path.name,preview='previews/'+id+'.png',validation=v))
 if not args.only:(ROOT/'manifest.json').write_text(json.dumps(records,indent=2))
if __name__=='__main__':main()
