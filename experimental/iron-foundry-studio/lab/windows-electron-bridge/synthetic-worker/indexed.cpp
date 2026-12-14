// IFS 003G bounded independent geometric checker. Binary32 -> exact per-axis integer lattice.
// Requires C++20 GCC/Clang, little endian and __int128. No solver dependency.
#include <iostream>
#include <iomanip>
#include <fstream>
#include <vector>
#include <array>
#include <numeric>
#include <algorithm>
#include <limits>
#include <stdexcept>
#include <string>
#include <cmath>
#include <cstdint>
#include <bit>
#include <memory>
#include <map>
#include <set>
#include <chrono>
#include <cstdio>
#ifdef __linux__
#include <sys/prctl.h>
#include <sys/resource.h>
#include <signal.h>
#include <unistd.h>
#endif
using namespace std;
using U=uint32_t;using L=int64_t;using Q=__int128_t;
using V=array<float,3>;using I=array<L,3>;using F=array<U,3>;
unsigned long long maxPairs=0,work=0,candidates=0,transverse=0;
U maxFacets=0;
int expo[3]={1000,1000,1000};V lo={INFINITY,INFINITY,INFINITY},hi={-INFINITY,-INFINITY,-INFINITY};
string stage="header";int fileIndex=0;
void need(bool ok,const char* code){if(!ok)throw runtime_error(code);}
void tick(){if(++work>maxPairs)throw runtime_error("VALIDATION_BUDGET_EXCEEDED");}
int sign(Q d){return (d>0)-(d<0);}
I sub(I a,const I& b){for(int i=0;i<3;i++)a[i]-=b[i];return a;}
Q det(const I&a,const I&b,const I&c){
 return Q(a[0])*(Q(b[1])*c[2]-Q(b[2])*c[1])+Q(a[1])*(Q(b[2])*c[0]-Q(b[0])*c[2])+Q(a[2])*(Q(b[0])*c[1]-Q(b[1])*c[0]);}
int orient(const I&a,const I&b,const I&c,const I&p){return sign(det(sub(b,a),sub(c,a),sub(p,a)));}
int ori(const I&a,const I&b,const I&c,int axis){
 int i=(axis+1)%3,j=(axis+2)%3;
 return sign(Q(b[i]-a[i])*(c[j]-a[j])-Q(b[j]-a[j])*(c[i]-a[i]));}
int projection(const I&a,const I&b,const I&c){
 for(int k=0;k<3;k++)if(ori(a,b,c,k))return k;
 throw runtime_error("DEGENERATE_FACE");}
bool same(int x,int y,int z){return (x>=0&&y>=0&&z>=0)||(x<=0&&y<=0&&z<=0);}
bool contains(const I&a,const I&b,const I&c,const I&p,int axis){
 return same(ori(a,b,p,axis),ori(b,c,p,axis),ori(c,a,p,axis));}
bool seg2(const I&a,const I&b,const I&c,const I&d,int k){
 for(int i=0;i<3;i++)if(i!=k && (min(a[i],b[i])>max(c[i],d[i])||min(c[i],d[i])>max(a[i],b[i])))return false;
 return ori(a,b,c,k)*ori(a,b,d,k)<=0&&ori(c,d,a,k)*ori(c,d,b,k)<=0;}
using T=array<I,3>;
// 0 disjoint; 1 contact (including coplanar); 2 strict edge through triangle interior.
int segtri(const I&p,const I&q,const T& t){
 const auto &[a,b,c]=t;
 int x=orient(a,b,c,p),y=orient(a,b,c,q);
 if(x*y>0)return 0;
 if(!x||!y){int k=projection(a,b,c);
  if((!x&&contains(a,b,c,p,k))||(!y&&contains(a,b,c,q,k)))return 1;
  if(x||y)return 0;
  return seg2(p,q,a,b,k)||seg2(p,q,b,c,k)||seg2(p,q,c,a,k);}
 int i=orient(p,q,a,b),j=orient(p,q,b,c),k=orient(p,q,c,a);
 return same(i,j,k)?(i&&j&&k?2:1):0;}
int collide(const T&a,const T&b,bool within){
 if(within){
  int iA=0,iB=0,shared=0;
  for(int i=0;i<3;i++)for(int j=0;j<3;j++)if(a[i]==b[j]){iA|=1<<i;iB|=1<<j;shared++;}
  if(shared==3)return 1;
  if(shared==2){
   int i=countr_zero(unsigned(iA^7)),j=countr_zero(unsigned(iB^7));
   if(orient(a[0],a[1],a[2],b[j]))return 0; // shared edge, different planes
   int k=projection(a[0],a[1],a[2]);
   const auto&p=a[(i+1)%3];const auto&q=a[(i+2)%3];
   return ori(p,q,a[i],k)==ori(p,q,b[j],k);}
  if(shared==1){
   int i=countr_zero(unsigned(iA)),j=countr_zero(unsigned(iB));
   return segtri(a[(i+1)%3],a[(i+2)%3],b)||segtri(b[(j+1)%3],b[(j+2)%3],a);}
 }
 int best=0;
 for(int i=0;i<3;i++){
  best=max({best,segtri(a[i],a[(i+1)%3],b),segtri(b[i],b[(i+1)%3],a)});
  if(best==2||(within&&best))break;}
 return best;
}
struct Box{
 V a={INFINITY,INFINITY,INFINITY},b={-INFINITY,-INFINITY,-INFINITY};
 void add(const V& p){for(int i=0;i<3;i++){a[i]=min(a[i],p[i]);b[i]=max(b[i],p[i]);}}
 void add(const Box& q){add(q.a);add(q.b);}
 bool meets(const Box& t)const{return a[0]<=t.b[0]&&t.a[0]<=b[0]&&a[1]<=t.b[1]&&t.a[1]<=b[1]&&a[2]<=t.b[2]&&t.a[2]<=b[2];}
 bool ray(const V&p,int k)const{
  for(int i=0;i<3;i++)if(p[i]>b[i]||(k!=i&&p[i]<a[i]))return false;
  return true;}
};
struct Node{Box box;U start,end,l=0,r=0;};
struct Mesh{
 U n=0; vector<F> f,adj;vector<V> v;vector<I> g;
 vector<U> ord,comp; vector<Box> bounds;vector<Node> tree;
 vector<vector<U>> shells; vector<Q> vol;
 U outer=0,inward=0;long double volume=0;
 U count(const string& path,bool pre){
  ifstream is(path,ios::binary|ios::ate);auto len=is.tellg();is.seekg(80);U nf;
  need(is&&is.read((char*)&nf,4)&&nf&&84+50LL*nf==len,"INVALID_STL_LENGTH");
  need(nf<=maxFacets,"VALIDATION_BUDGET_EXCEEDED");
  if(pre){
   float record[12];char tag[2];
   for(U i=0;i<nf;i++){
    is.read((char*)record,48);is.read(tag,2);
    for(int j=0;j<12;j++){float x=record[j];need(isfinite(x),"NONFINITE");
     if(j<3)continue;int k=j%3;lo[k]=min(lo[k],x);hi[k]=max(hi[k],x);
     if(x!=0){U u=bit_cast<U>(x); int e=(u>>23)&255;
      U m=(u&8388607U)|(e?8388608U:0U);expo[k]=min(expo[k],(e?e-150:-149)+countr_zero(m));}}
   }
   need(bool(is),"TRUNCATED");
  }
  return nf;}
 void init(const string& path){
  stage="index";n=count(path,false);
  struct Corner{V p;U index;};vector<Corner> pool(3*n);
  ifstream is(path,ios::binary);is.seekg(84);
  for(U i=0;i<n;i++){
    float normal[3];char tag[2];is.read((char*)normal,12);
    for(U j=3*i;j<3*i+3;j++){is.read((char*)pool[j].p.data(),12);pool[j].index=j;
     for(auto z:pool[j].p)need(isfinite(z),"NONFINITE");}
    is.read(tag,2);}
  need(bool(is),"TRUNCATED");
  sort(pool.begin(),pool.end(),[](auto&x,auto&y){return x.p<y.p;});
  f.resize(n);v.reserve(n/2+1);
  for(const auto&c:pool){if(v.empty()||v.back()!=c.p)v.push_back(c.p);f[c.index/3][c.index%3]=v.size()-1;}
  vector<Corner>().swap(pool);
  g.resize(v.size());
  for(U i=0;i<v.size();i++)for(int k=0;k<3;k++){
   double s=ldexp(double(v[i][k])-double(lo[k]),-expo[k]);
   need(s>=0 && s<549755813888. && s==floor(s),"LATTICE_BUDGET_EXCEEDED");g[i][k]=L(s);}
  for(auto&face:f)projection(g[face[0]],g[face[1]],g[face[2]]);
  topology();build();stage="embeddedness";pairs(0,*this,0,nullptr,nullptr);nest();
 }
 void topology(){
  stage="edgePairing";struct Edge{U a,b,c;};vector<Edge> edges(n*3);
  for(U i=0;i<n;i++)for(U j=0;j<3;j++){U a=f[i][j],b=f[i][(j+1)%3];edges[i*3+j]={min(a,b),max(a,b),3*i+j};}
  sort(edges.begin(),edges.end(),[](auto&x,auto&y){return x.a==y.a?x.b<y.b:x.a<y.a;});
  vector<U> next(n*3);adj.resize(n);
  for(U i=0;i<edges.size();i+=2){
   auto&e=edges[i];need(i+1<edges.size()&&e.a==edges[i+1].a&&e.b==edges[i+1].b,"BOUNDARY_EDGE");
   need(i+2>=edges.size()||e.a!=edges[i+2].a||e.b!=edges[i+2].b,"NONMANIFOLD_EDGE");
   U a=e.c,b=edges[i+1].c; need(f[a/3][a%3]!=f[b/3][b%3],"EDGE_WINDING");
   next[a]=3*(b/3)+(b%3+1)%3;next[b]=3*(a/3)+(a%3+1)%3;
   adj[a/3][a%3]=b/3;adj[b/3][b%3]=a/3;}
  vector<Edge>().swap(edges);
  stage="vertexFans";vector<char> seen(v.size());
  for(U i=0;i<next.size();i++)if(next[i]!=UINT32_MAX){
   U vert=f[i/3][i%3];need(!seen[vert],"DISCONNECTED_VERTEX_FAN");seen[vert]=1;U k=i;
   do{U prev=k;k=next[k];next[prev]=UINT32_MAX;}while(k!=i);}
  vector<U>().swap(next);
  comp.assign(n,UINT32_MAX);
  for(U i=0;i<n;i++)if(comp[i]==UINT32_MAX){
   U id=shells.size();need(id<4096,"VALIDATION_BUDGET_EXCEEDED");
   shells.push_back({i});auto& q=shells.back();comp[i]=id;Q sum=0;
   for(size_t j=0;j<q.size();j++){
    U a=q[j];Q term=det(g[f[a][0]],g[f[a][1]],g[f[a][2]]);
    need(!__builtin_add_overflow(sum,term,&sum),"VOLUME_BUDGET_EXCEEDED");
    for(U k:adj[a])if(comp[k]==UINT32_MAX){comp[k]=id;q.push_back(k);}}
   need(sum!=0,"ZERO_SHELL_VOLUME");vol.push_back(sum);
   volume+=ldexp((long double)sum,expo[0]+expo[1]+expo[2])/6;
  }
 }
 U node(U a,U b){
  U idx=tree.size();tree.push_back({Box{},a,b});
  for(U i=a;i<b;i++)tree[idx].box.add(bounds[ord[i]]);
  if(b-a>8){
   auto&box=tree[idx].box;int k=0;for(int j=1;j<3;j++)if(box.b[j]-box.a[j]>box.b[k]-box.a[k])k=j;
   U m=(a+b)/2; nth_element(ord.begin()+a,ord.begin()+m,ord.begin()+b,[&](U i,U j){
     return double(bounds[i].a[k])+bounds[i].b[k]<double(bounds[j].a[k])+bounds[j].b[k];});
   U l=node(a,m),r=node(m,b);tree[idx].l=l;tree[idx].r=r;}
  return idx;}
 void build(){
  stage="bvh";bounds.resize(n);ord.resize(n);iota(ord.begin(),ord.end(),0U);
  for(U i=0;i<n;i++)for(U j:f[i])bounds[i].add(v[j]);
  tree.reserve(n/2+4);node(0,n);}
 T tri(U i)const{return {g[f[i][0]],g[f[i][1]],g[f[i][2]]};}
 void pairs(U i,Mesh&other,U j,vector<char>*sa,vector<char>*sb){
  const auto&a=tree[i];const auto&b=other.tree[j];bool self=(&other==this);
  tick();if(!a.box.meets(b.box))return;
  if(self&&i==j&&a.l){pairs(a.l,other,a.l,sa,sb);pairs(a.l,other,a.r,sa,sb);pairs(a.r,other,a.r,sa,sb);return;}
  if(a.l&&(!b.l||a.end-a.start>=b.end-b.start)){pairs(a.l,other,j,sa,sb);pairs(a.r,other,j,sa,sb);return;}
  if(b.l){pairs(i,other,b.l,sa,sb);pairs(i,other,b.r,sa,sb);return;}
  for(U x=a.start;x<a.end;x++)for(U y=(self&&i==j?x+1:b.start);y<b.end;y++){
   U u=ord[x],w=other.ord[y];if(!bounds[u].meets(other.bounds[w]))continue;tick();candidates++;
   int s=collide(tri(u),other.tri(w),self);
   if(s){need(!self,"SELF_INTERSECTION");(*sa)[u]=(*sb)[w]=1;if(s==2)transverse++;}}
 }
 // Exact parity ray. Edge or coplanar hits mark the witness ambiguous; caller retries.
 bool ray(U nodeId,const V&p,const I&q,int axis,U skip,U& hits)const{
  auto& nd=tree[nodeId];tick();if(!nd.box.ray(p,axis))return true;
  if(nd.l)return ray(nd.l,p,q,axis,skip,hits)&&ray(nd.r,p,q,axis,skip,hits);
  for(U ii=nd.start;ii<nd.end;ii++){
   U i=ord[ii];if(comp[i]==skip||!bounds[i].ray(p,axis))continue;
   auto t=tri(i);const auto&[a,b,c]=t;int n=ori(a,b,c,axis);
   if(!n)return false;
   int x=ori(a,b,q,axis),y=ori(b,c,q,axis),z=ori(c,a,q,axis);
   if(!same(x,y,z))continue;
   int side=orient(a,b,c,q);
   if(side*n>0)continue;
   if(!x||!y||!z||!side)return false;
   hits++;}
  return true;}
 bool inside(const Mesh&o,const vector<U>&patch,U skip=UINT32_MAX)const{
  for(U i:patch)for(U j:f[i])for(int k=0;k<3;k++){U h=0;
   if(o.ray(0,v[j],g[j],k,skip,h))return h%2;}
  throw runtime_error("AMBIGUOUS_NESTING");}
 void nest(){
  stage="nesting";
  for(U i=0;i<shells.size();i++){
   bool inner=shells.size()>1&&inside(*this,shells[i],i);
   need((vol[i]<0)==inner,"NESTING_WINDING");if(inner)inward++;else outer++;}
  need(volume>0,"INVALID_VOLUME");}
};

// Conservative geometric union: exact oriented protected faces; only contact faces and
// non-contact patches proved inside the other volume may be removed.
struct Stats{U seam=0,interior=0,protectedCount=0;};
Stats mark(const Mesh&a,const Mesh&b,vector<char>&flags){
 Stats s; s.seam=count(flags.begin(),flags.end(),1);
 vector<U> patch;
 for(U i=0;i<a.n;i++)if(!flags[i]){
   patch.clear();patch.push_back(i);flags[i]=2;
   for(size_t j=0;j<patch.size();j++)for(U k:a.adj[patch[j]])if(!flags[k]){flags[k]=2;patch.push_back(k);}
   if(a.inside(b,patch)){s.interior+=patch.size();for(U k:patch)flags[k]=3;}
   else s.protectedCount+=patch.size();}
 return s;}
using D=array<double,3>;
D delta(D a,const D&b){for(int i=0;i<3;i++)a[i]-=b[i];return a;}
double dot(const D&a,const D&b){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2];}
D cross(const D&a,const D&b){return {a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]};}
D point(const V&a){return {a[0],a[1],a[2]};}
D blend(D a,D b,double w){for(int k=0;k<3;k++)a[k]+=w*(b[k]-a[k]);return a;}
constexpr double seamEps=0.00006;
bool nearFace(D p,D a,D b,D c,const D&direction){
 D n=cross(delta(b,a),delta(c,a));
 if(dot(n,direction)<=0)return false;
 double d=dot(n,delta(p,a));if(d*d>seamEps*seamEps*dot(n,n))return false;
 bool inside=true;
 for(int i=0;i<3;i++){
  D edge=delta(b,a);
  if(dot(cross(edge,delta(p,a)),n)<0)inside=false;
  double t=clamp(dot(edge,delta(p,a))/dot(edge,edge),0.,1.);
  D diff=delta(p,blend(a,b,t));if(dot(diff,diff)<=seamEps*seamEps)return true;
  swap(a,b);swap(b,c);}
 return inside;}
bool pointSeam(const Mesh&m,const vector<char>&flags,U idx,const D&p,const D&norm){
 const auto&nd=m.tree[idx];tick();
 for(int k=0;k<3;k++)if(p[k]<nd.box.a[k]-seamEps||p[k]>nd.box.b[k]+seamEps)return false;
 if(nd.l)return pointSeam(m,flags,nd.l,p,norm)||pointSeam(m,flags,nd.r,p,norm);
 for(U k=nd.start;k<nd.end;k++){U i=m.ord[k];if(flags[i]!=1)continue;
  auto&f=m.f[i];if(nearFace(p,point(m.v[f[0]]),point(m.v[f[1]]),point(m.v[f[2]]),norm))return true;}
 return false;}
U missing=0,extra=0,offSeam=0,retained=0;
Stats countA,countB;
void verifyUnion(Mesh&a,Mesh&b,Mesh&c){
 stage="unionContact";vector<char>sa(a.n),sb(b.n);
 a.pairs(0,b,0,&sa,&sb);need(transverse>0,"NO_STRICT_OVERLAP");
 stage="unionMask";countA=mark(a,b,sa);countB=mark(b,a,sb);
 need(countA.protectedCount>0&&countB.protectedCount>0,"INSUFFICIENT_PROTECTED_COVERAGE");
 need(c.outer==1,"UNJOINED_SOLIDS");
 need(c.volume>max(a.volume,b.volume)&&c.volume<a.volume+b.volume,"NO_PARTIAL_OVERLAP");
 Mesh* ms[]={&a,&b,&c};vector<U> labels[3];U rank=0,index[3]={};
 for(int i=0;i<3;i++)labels[i].resize(ms[i]->v.size());
 for(;;){
  V low={INFINITY,INFINITY,INFINITY};bool any=false;
  for(int j=0;j<3;j++)if(index[j]<ms[j]->v.size()){any=true;low=min(low,ms[j]->v[index[j]]);}
  if(!any)break;
  for(int j=0;j<3;j++)if(index[j]<ms[j]->v.size()&&ms[j]->v[index[j]]==low)labels[j][index[j]++]=rank;
  rank++;}
 auto key=[&](int j,U f){auto t=ms[j]->f[f];for(auto&x:t)x=labels[j][x];rotate(t.begin(),min_element(t.begin(),t.end()),t.end());return t;};
 stage="retainedFaces";vector<F> needFaces;needFaces.reserve(countA.protectedCount+countB.protectedCount);
 for(U i=0;i<a.n;i++)if(sa[i]==2)needFaces.push_back(key(0,i));
 for(U i=0;i<b.n;i++)if(sb[i]==2)needFaces.push_back(key(1,i));
 sort(needFaces.begin(),needFaces.end());
 vector<pair<F,U>> have(c.n);for(U i=0;i<c.n;i++)have[i]={key(2,i),i};sort(have.begin(),have.end());
 size_t ptr=0;vector<U> extras;
 for(auto&[k,i]:have){
  while(ptr<needFaces.size()&&needFaces[ptr]<k){missing++;ptr++;}
  if(ptr<needFaces.size()&&needFaces[ptr]==k){retained++;ptr++;}else extras.push_back(i);}
 missing+=needFaces.size()-ptr;extra=extras.size();
 need(missing==0,"PROTECTED_FACES_CHANGED");
 stage="seamWitness";
 for(U i:extras){
  auto f=c.f[i];D x=point(c.v[f[0]]),y=point(c.v[f[1]]),z=point(c.v[f[2]]);
  D norm=cross(delta(y,x),delta(z,x));
  D test[]={x,y,z,blend(x,y,.5),blend(y,z,.5),blend(z,x,.5),blend(blend(x,y,.5),z,1./3)};
  for(const D&p:test)if(!pointSeam(a,sa,0,p,norm)&&!pointSeam(b,sb,0,p,norm)){offSeam++;break;}}
 need(offSeam==0,"OFF_SEAM_CHANGE");
}
int main(int argc,char** argv){
 static_assert(endian::native==endian::little&&sizeof(float)==4&&numeric_limits<float>::is_iec559);
 vector<unique_ptr<Mesh>>m;string err;int done=0;unsigned long long estimate=0;
 try{
  need(argc==6||argc==8,"ARGUMENTS");maxFacets=stoul(argv[1]);maxPairs=stoull(argv[2]);auto memory=stoull(argv[3]);string mode=argv[4];
  need(maxFacets<=32000000&&(mode=="audit"&&argc==6||mode=="union"&&argc==8),"ARGUMENTS");
  #ifdef __linux__
  auto parent=getenv("IFS_CHECK_PARENT");
  if(parent){need(prctl(PR_SET_PDEATHSIG,SIGKILL)==0&&getppid()==atoi(parent),"PARENT_LOST");}
  struct rlimit r;
  need(getrlimit(RLIMIT_AS,&r)==0,"MEMORY_GUARD_FAILED");
  r.rlim_cur=min<rlim_t>(r.rlim_cur,memory);need(setrlimit(RLIMIT_AS,&r)==0,"MEMORY_GUARD_FAILED");
#endif
  estimate=32ULL*1024*1024;
  for(int j=5;j<argc;j++){fileIndex=j-5;m.push_back(make_unique<Mesh>());
   estimate+=220ULL*m.back()->count(argv[j],true);}
  need(estimate<=memory,"VALIDATION_BUDGET_EXCEEDED");
  for(int k=0;k<3;k++)need(expo[k]<1000&&ldexp(double(hi[k])-double(lo[k]),-expo[k])<549755813888.,"LATTICE_BUDGET_EXCEEDED");
  for(int j=5;j<argc;j++){fileIndex=j-5;m[fileIndex]->init(argv[j]);done++;}
  if(mode=="union")verifyUnion(*m[0],*m[1],*m[2]);
  stage="complete";
 }catch(const bad_alloc&){err="VALIDATION_BUDGET_EXCEEDED";}catch(const runtime_error&e){err=e.what();}catch(...){err="INTERNAL_FAILURE";}
 cout<<setprecision(17)<<"{\"stage\":\""<<stage<<"\",\"reason\":\""<<err<<"\",\"inputIndex\":"<<fileIndex
 <<",\"estimatedBytes\":"<<estimate<<",\"work\":"<<work<<",\"candidatePairs\":"<<candidates<<",\"verified\":[";
 for(int j=0;j<done;j++){if(j)cout<<",";auto&r=*m[j];cout<<"{\"faces\":"<<r.n<<",\"vertices\":"<<r.v.size()
 <<",\"shells\":"<<r.shells.size()<<",\"outers\":"<<r.outer<<",\"cavities\":"<<r.inward<<",\"volume\":"<<r.volume<<"}";}
 cout<<"],\"crossingPairs\":"<<transverse<<",\"a\":["<<countA.protectedCount<<","<<countA.interior<<","<<countA.seam<<"],\"b\":["<<countB.protectedCount<<","<<countB.interior<<","<<countB.seam<<"],\"retained\":"<<retained<<",\"missing\":"<<missing<<",\"new\":"<<extra<<",\"offSeam\":"<<offSeam<<"}\n";
 return err.empty()?0:2;
}

