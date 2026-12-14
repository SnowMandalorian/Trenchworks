// Isolated research adapter. The adjacent 003G source is included unmodified.
#define main indexed003g_main
#include "indexed.cpp"
#undef main
using namespace std;

// Only transverse edge-inside-face intersections are accepted. Contacts with
// touching vertices, coincident edges or planes require another solver.
void report(const Mesh&a,U i,const Mesh&b,U nid,ostream&out,U&rows){
 auto &nd=b.tree[nid];tick();
 if(!a.bounds[i].meets(nd.box))return;
 if(nd.l){report(a,i,b,nd.l,out,rows);report(a,i,b,nd.r,out,rows);return;}
 for(U q=nd.start;q<nd.end;q++){
  U j=b.ord[q];if(!a.bounds[i].meets(b.bounds[j]))continue;
  auto x=a.tri(i),y=b.tri(j);U count=0,bits=0;
  for(U k=0;k<6;k++){
    auto &p=k<3?x:y;auto &t=k<3?y:x;
    int hit=segtri(p[k%3],p[(k+1)%3],t);need(hit!=1,"NONTRANSVERSE_CONTACT");
    if(hit){count++;bits|=1u<<k;}
  }
  if(count){need(count==2,"AMBIGUOUS_CROSSING");need(++rows<=100000,"SEAM_BUDGET");out<<i<<" "<<j<<" "<<bits<<"\n";}
 }
}
bool classified(const Mesh&b,V p,I q){
 for(int k=0;k<3;k++){
  U count=0;if(b.ray(0,p,q,k,UINT32_MAX,count))return count%2;
 }
 throw runtime_error("AMBIGUOUS_CORNER");
}
void side(const string&prefix,const Mesh&a,const Mesh&b,const vector<char>&mask){
 ofstream raw(prefix+".mask",ios::binary),corners(prefix+".corners");
 for(U i=0;i<a.n;i++)if(mask[i]==1){
  U bits=0;for(U k=0;k<3;k++){auto v=a.f[i][k];bits|=classified(b,a.v[v],a.g[v])<<k;}
  corners<<i<<" "<<bits<<"\n";
 }
 for(U i=0;i<a.shells.size();i++)if(a.vol[i]<0){
  for(U f:a.shells[i])need(mask[f]==2,"CAVITY_TOUCHED");
 }
 raw.write(mask.data(),mask.size());raw.close();corners.close();need(raw&&corners,"MASK_OUTPUT");
}
int main(int argc,char**argv){
 try{
  need(argc==4,"ARGUMENTS");
  static_assert(endian::native==endian::little&&sizeof(float)==4&&numeric_limits<float>::is_iec559);
  maxFacets=5000000;maxPairs=700000000;
  const string pre(argv[3]);
  Mesh a,b;auto n=a.count(argv[1],true),m=b.count(argv[2],true);
  need(n+m<=9000000,"INPUT_BUDGET");
  for(int k=0;k<3;k++)need(expo[k]<1000&&ldexp(double(hi[k])-double(lo[k]),-expo[k])<549755813888.,"LATTICE_BUDGET_EXCEEDED");
  a.init(argv[1]);b.init(argv[2]);need(a.outer==1&&b.outer==1,"SOURCE_OUTERS");
  vector<char>u(n),v(m);a.pairs(0,b,0,&u,&v);need(transverse>0,"NO_STRICT_OVERLAP");
  Stats aa=mark(a,b,u),bb=mark(b,a,v);
  need(aa.protectedCount>0&&bb.protectedCount>0,"NO_PROTECTED_SURFACE");
  ofstream pairsout(pre+".pairs");U rows=0;
  for(U i=0;i<n;i++)if(u[i]==1)report(a,i,b,0,pairsout,rows);
  pairsout.close();need(pairsout&&rows==transverse,"PAIR_OUTPUT");
  side(pre+"A",a,b,u);side(pre+"B",b,a,v);
  cout<<setprecision(17)<<"{\"crossings\":"<<rows<<",\"work\":"<<work<<",\"sides\":[";
  auto stats=[](const Mesh&t,const Stats&s){
   cout<<"{\"protected\":"<<s.protectedCount<<",\"interior\":"<<s.interior<<",\"seam\":"<<s.seam<<",\"volume\":"<<t.volume<<",\"cavities\":"<<t.inward<<"}";
  };
  stats(a,aa);cout<<",";stats(b,bb);cout<<"]}\n";return 0;
 }catch(const exception&e){cerr<<stage<<" "<<e.what()<<"\n";return 2;}
}
