// Synthetic fixture only. Two analytic solids, no art, no import path.
// Uniform tessellations preserve exact axis-aligned planes in binary32.
#include <array>
#include <vector>
#include <iostream>
#include <fstream>
#include <stdexcept>
#include <filesystem>
#include <cstdint>
#include <bit>
#include <string>
using Point=std::array<float,3>;
using Grid=std::array<std::vector<float>,3>;
using Counts=std::array<unsigned,3>;
static Grid grid(Point lo,Point lengths,Counts counts,int side,bool quick){
 Grid out;
 for(unsigned k=0;k<3;k++){
  for(unsigned i=0;i<=counts[k];i++){
   if(quick && i>0 && i<counts[k] && (side==0?counts[k]-i:i)>96)continue;
   out[k].push_back(float(double(lo[k])+double(lengths[k])*i/counts[k]));
  }
 }
 return out;
}
static void emit(const char*file,const std::vector<Grid>&grids){
 if(std::filesystem::exists(file))throw std::runtime_error("expected fresh directory");
 std::ofstream f(file,std::ios::binary);
 std::uint32_t count=0;
 for(auto&g:grids)for(unsigned k=0;k<3;k++)
  count+=4*(g[(k+1)%3].size()-1)*(g[(k+2)%3].size()-1);
 char header[80]="Synthetic uniform gridded boxes; no artwork";
 f.write(header,80);f.write(reinterpret_cast<const char*>(&count),4);
 unsigned written=0;
 bool inner=false;
 for(auto&g:grids){
  for(unsigned k=0;k<3;k++){
   unsigned x=(k+1)%3,y=(k+2)%3;
   for(unsigned hi=0;hi<2;hi++){
    bool reverse=bool(hi)==inner;
    auto point=[&](unsigned a,unsigned b){
     Point p{};p[k]=hi?g[k].back():g[k].front();p[x]=g[x][a];p[y]=g[y][b];return p;
    };
    auto triangle=[&](Point a,Point b,Point c){
     Point normal{};normal[k]=reverse?-1.f:1.f;
     if(reverse)std::swap(b,c);
     Point record[4]={normal,a,b,c};
     f.write(reinterpret_cast<const char*>(record),48);f.put(0);f.put(0);written++;
    };
    for(unsigned i=1;i<g[x].size();i++)for(unsigned j=1;j<g[y].size();j++){
     auto a=point(i-1,j-1),b=point(i,j-1),c=point(i,j),d=point(i-1,j);
     triangle(a,b,c);triangle(a,c,d);
    }
   }
  }
  inner=true;
 }
 f.close();if(!f||count!=written)throw std::runtime_error("fixture write");
 std::cout<<file<<" "<<written<<"\n";
}
int main(int argc,char**argv){
 static_assert(sizeof(Point)==12&&std::endian::native==std::endian::little);
 // Diagnostic only: remove far-away interior grid lines to check the exact
 // same contact zone inexpensively. The full test never invokes --rim.
 bool rim=argc==2&&std::string(argv[1])=="--rim";
 if(argc!=1&&!rim)return 2;
 try{
  emit("A.stl",{grid({0,0,0},{20,18,10},{696,673,353},0,rim)});
  std::vector<Grid> b{grid({18.65625f,16.53125f,8.609375f},{16,18,8},{736,820,366},1,rim)};
  for(unsigned i=0;i<10;i++)
   b.push_back(grid({22.f+2*(i%5),20.f+3*(i/5),11.f},{1,1,1},{1,1,1},0,false));
  emit("B.stl",b);
 }catch(const std::exception&e){std::cerr<<e.what()<<"\n";return 2;}
}
