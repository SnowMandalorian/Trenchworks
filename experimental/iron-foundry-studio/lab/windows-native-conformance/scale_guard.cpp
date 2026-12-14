// Separate dense synthetic-only Win64 conformance host. No user job, path, CLI or app API.
// The child is assigned at process creation (Windows 10+) rather than racing
// a subsequent AssignProcessToJobObject call. The job handle is not inherited.
#define WINVER 0x0A00
#define _WIN32_WINNT 0x0A00
#include <windows.h>
#include <iostream>
#include <fstream>
#include <string>
#include <vector>
#include <stdexcept>
using namespace std;
struct Handle {
 HANDLE h=nullptr;
 Handle(HANDLE h_=nullptr):h(h_){}
 Handle(const Handle&)=delete;
 Handle& operator=(const Handle&)=delete;
 ~Handle(){reset();}
 void reset(){if(h&&h!=INVALID_HANDLE_VALUE)CloseHandle(h);h=nullptr;}
};
static void must(bool ok,const char* why){
 if(!ok)throw runtime_error(string(why)+" Win32="+to_string(GetLastError()));
}
struct Attributes {
 vector<unsigned char> bytes;
 LPPROC_THREAD_ATTRIBUTE_LIST list=nullptr;
 Attributes(){
  SIZE_T n=0;InitializeProcThreadAttributeList(nullptr,2,0,&n);
  must(n!=0,"attribute size");bytes.resize(n);
  auto q=reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(bytes.data());
  must(InitializeProcThreadAttributeList(q,2,0,&n),"attribute init");list=q;
 }
 ~Attributes(){if(list)DeleteProcThreadAttributeList(list);}
 void add(DWORD_PTR kind,void* p,size_t n){
  must(UpdateProcThreadAttribute(list,0,kind,p,n,nullptr,nullptr),"attribute assignment");
 }
};
static void run(const wstring&root,bool probe){
 Handle job(CreateJobObjectW(nullptr,nullptr));must(job.h,"job");
 JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};
 auto &basic=limits.BasicLimitInformation;
 basic.LimitFlags=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE|JOB_OBJECT_LIMIT_ACTIVE_PROCESS|
    JOB_OBJECT_LIMIT_JOB_MEMORY|JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION|JOB_OBJECT_LIMIT_PROCESS_TIME;
 basic.PerProcessUserTimeLimit.QuadPart=350LL*10000000;
 basic.ActiveProcessLimit=3;
 limits.JobMemoryLimit=SIZE_T(4200)*1024*1024;
 must(SetInformationJobObject(job.h,JobObjectExtendedLimitInformation,&limits,sizeof(limits)),"set limits");
 SECURITY_ATTRIBUTES sa{sizeof(SECURITY_ATTRIBUTES),nullptr,TRUE};
 Handle log(CreateFileW((root+(probe?L"guard-test.log":L"scale-result.json")).c_str(),
    GENERIC_WRITE,FILE_SHARE_READ,&sa,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,nullptr));
 Handle nullin(CreateFileW(L"NUL",GENERIC_READ,FILE_SHARE_READ|FILE_SHARE_WRITE,&sa,
                    OPEN_EXISTING,FILE_ATTRIBUTE_NORMAL,nullptr));
 must(log.h!=INVALID_HANDLE_VALUE&&nullin.h!=INVALID_HANDLE_VALUE,"fresh log / input");
 Attributes attrs;HANDLE hs[]={nullin.h,log.h};
 attrs.add(PROC_THREAD_ATTRIBUTE_HANDLE_LIST,hs,sizeof(hs));
 attrs.add(PROC_THREAD_ATTRIBUTE_JOB_LIST,&job.h,sizeof(job.h));
 STARTUPINFOEXW si{};si.StartupInfo.cb=sizeof(si);
 si.StartupInfo.dwFlags=STARTF_USESTDHANDLES;
 si.StartupInfo.hStdInput=nullin.h;si.StartupInfo.hStdOutput=si.StartupInfo.hStdError=log.h;
 si.lpAttributeList=attrs.list;
 const wstring exe=root+L"py\\python.exe";
 wstring args=L"\""+exe+L"\" -IB scale.py"+(probe?L" --guard-probe":L"");
 PROCESS_INFORMATION pi{};
 must(CreateProcessW(exe.c_str(),args.data(),nullptr,nullptr,TRUE,
    EXTENDED_STARTUPINFO_PRESENT|CREATE_NO_WINDOW|CREATE_SUSPENDED,
    nullptr,root.c_str(),&si.StartupInfo,&pi),"contained launch");
 Handle proc(pi.hProcess),thread(pi.hThread);
 BOOL member=FALSE;
 if(!IsProcessInJob(proc.h,job.h,&member)||!member){
  TerminateProcess(proc.h,91);throw runtime_error("child not contained");
 }
 must(ResumeThread(thread.h)!=DWORD(-1),"resume");
 if(probe){
  DWORD pid=0;
  for(int i=0;i<1800&&!pid;i++){
   if(WaitForSingleObject(proc.h,50)!=WAIT_TIMEOUT)break;
   ifstream in("guard-leaf.pid");in>>pid;
  }
  must(pid!=0&&pid!=pi.dwProcessId,"probe child");
  Handle leaf(OpenProcess(SYNCHRONIZE|PROCESS_QUERY_LIMITED_INFORMATION,FALSE,pid));
  member=FALSE;
  must(leaf.h&&IsProcessInJob(leaf.h,job.h,&member)&&member,"descendant not contained");
  must(WaitForSingleObject(leaf.h,0)==WAIT_TIMEOUT,"descendant exited early");
  // The ONLY job handle is here. Closing it must terminate both still-live processes.
  job.reset();
  must(WaitForSingleObject(proc.h,5000)==WAIT_OBJECT_0&&WaitForSingleObject(leaf.h,5000)==WAIT_OBJECT_0,
       "kill-on-close did not reap the tree");
  cout<<"DENSE_INDEXER_CANCEL_OK\n";
 }else{
  must(WaitForSingleObject(proc.h,840000)==WAIT_OBJECT_0,"test timeout");
  DWORD code=1;must(GetExitCodeProcess(proc.h,&code)&&code==0,"synthetic test failure (see scale-result.json)");
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION observed{};
  must(QueryInformationJobObject(job.h,JobObjectExtendedLimitInformation,&observed,sizeof(observed),nullptr),"job stats");
  cout<<"DENSE_SYNTHETIC_JOB_PEAK_COMMIT_BYTES "<<observed.PeakJobMemoryUsed<<"\n";
 }
}
int main(int argc,char**){
 static_assert(sizeof(void*)==8);
 try{
  must(argc==1,"no input arguments allowed");
  wchar_t module[32768];DWORD len=GetModuleFileNameW(nullptr,module,32768);must(len&&len<32768,"module");
  wstring name(module,len),root=name.substr(0,name.find_last_of(L"\\/")+1);
  must(SetCurrentDirectoryW(root.c_str()),"working directory");
  run(root,true);run(root,false);return 0;
 }catch(const exception&e){cerr<<e.what()<<"\n";return 2;}
}
