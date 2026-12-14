// Win64 lab ONLY: every process role executes THIS EXACT image, never a caller
// supplied executable, folder, PID or command. Public entry takes no arguments.
// An independent observer retains a failsafe outer Job until all assertions pass.
// If the parent dies, ONLY the inner job handle should be responsible for stopping
// both descendants; the observer verifies them before its outer job closes.
#define main unused_small_control_main
#include "guard.cpp"
#undef main
#include <tlhelp32.h>
#include <array>
#include <cstdint>
#include <sstream>

enum class Mode : DWORD { Normal, HostLost, BadPID, BadStart, LostBeforeResume };
constexpr DWORD magic=0x37514a49;
constexpr DWORD refused=45;
struct Frame {
 DWORD code;
 Mode mode;
 HANDLE board;
 HANDLE release;
 HANDLE parent;
 DWORD owner;
 uint64_t birth;
};
struct Board {
 volatile LONG guard=0,worker=0,leaf=0;
 volatile LONG armed=0,ready=0,reaped=0,finished=0,refusal=0,ownerPinned=0,spawned=0;
};
struct Child { Handle process,thread; DWORD id=0; };
struct Mapping {
 Board* ptr;
 explicit Mapping(HANDLE map):ptr(static_cast<Board*>(MapViewOfFile(map,FILE_MAP_ALL_ACCESS,0,0,sizeof(Board)))){
  must(ptr,"map status");
 }
 ~Mapping(){if(ptr)UnmapViewOfFile(ptr);}
};
static LONG read(volatile LONG&v){return InterlockedCompareExchange(&v,0,0);}
static void setstate(volatile LONG&v,LONG value=1){InterlockedExchange(&v,value);}
static wstring image(HANDLE p){
 wchar_t buf[32768];DWORD len=32768;
 must(QueryFullProcessImageNameW(p,0,buf,&len),"image identity");return wstring(buf,len);
}
static uint64_t birth(HANDLE p){
 FILETIME c,e,k,u;
 must(GetProcessTimes(p,&c,&e,&k,&u),"creation time");
 return (uint64_t(c.dwHighDateTime)<<32)|c.dwLowDateTime;
}
static DWORD creator(DWORD pid){
 Handle snap(CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS,0));
 must(snap.h!=INVALID_HANDLE_VALUE,"lineage snapshot");
 PROCESSENTRY32W e{};e.dwSize=sizeof(e);
 must(Process32FirstW(snap.h,&e),"lineage start");
 do{if(e.th32ProcessID==pid)return e.th32ParentProcessID;}while(Process32NextW(snap.h,&e));
 throw runtime_error("lineage missing");
}
static void create_job(Handle&job,DWORD children){
 job.h=CreateJobObjectW(nullptr,nullptr);must(job.h,"job");
 DWORD flags=0;must(GetHandleInformation(job.h,&flags)&&!(flags&HANDLE_FLAG_INHERIT),"job handle must stay private");
 JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};
 auto &b=limits.BasicLimitInformation;
 b.LimitFlags=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE|JOB_OBJECT_LIMIT_ACTIVE_PROCESS|
   JOB_OBJECT_LIMIT_JOB_MEMORY|JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION;
 b.ActiveProcessLimit=children;limits.JobMemoryLimit=SIZE_T(128)*1024*1024;
 must(SetInformationJobObject(job.h,JobObjectExtendedLimitInformation,&limits,sizeof(limits)),"job limits");
}
static void start(Child&out,const wchar_t*role,Frame frame,HANDLE job=nullptr){
 // The only executable is this test image, with an internal role constant.
 const wstring self=image(GetCurrentProcess());
 wstring cmd=L"\""+self+L"\" "+role;
 SECURITY_ATTRIBUTES sa{sizeof(SECURITY_ATTRIBUTES),nullptr,TRUE};
 Handle rd,wr;must(CreatePipe(&rd.h,&wr.h,&sa,0),"pipe");
 must(SetHandleInformation(wr.h,HANDLE_FLAG_INHERIT,0),"private pipe writer");
 DWORD bytes=0;
 must(WriteFile(wr.h,&frame,sizeof(frame),&bytes,nullptr)&&bytes==sizeof(frame),"frame send");wr.reset();
 Handle nullout(CreateFileW(L"NUL",GENERIC_WRITE,FILE_SHARE_READ|FILE_SHARE_WRITE,&sa,OPEN_EXISTING,FILE_ATTRIBUTE_NORMAL,nullptr));
 must(nullout.h!=INVALID_HANDLE_VALUE,"NUL");
 HANDLE inherited[]={rd.h,nullout.h,frame.board,frame.release,frame.parent};
 Attributes attrs;
 attrs.add(PROC_THREAD_ATTRIBUTE_HANDLE_LIST,inherited,sizeof(HANDLE)*(frame.parent?5:4));
 if(job)attrs.add(PROC_THREAD_ATTRIBUTE_JOB_LIST,&job,sizeof(job));
 STARTUPINFOEXW info{};info.StartupInfo.cb=sizeof(info);
 info.StartupInfo.dwFlags=STARTF_USESTDHANDLES;
 info.StartupInfo.hStdInput=rd.h;
 info.StartupInfo.hStdOutput=info.StartupInfo.hStdError=nullout.h;
 info.lpAttributeList=attrs.list;
 PROCESS_INFORMATION pi{};
 must(CreateProcessW(self.c_str(),cmd.data(),nullptr,nullptr,TRUE,
      CREATE_NO_WINDOW|EXTENDED_STARTUPINFO_PRESENT|CREATE_SUSPENDED,
      nullptr,nullptr,&info.StartupInfo,&pi),"fixed child");
 out.process.h=pi.hProcess;out.thread.h=pi.hThread;out.id=pi.dwProcessId;
 BOOL yes=FALSE;
 if(job&&(!IsProcessInJob(out.process.h,job,&yes)||!yes)){
    TerminateProcess(out.process.h,90);throw runtime_error("job assignment");
 }
}
static void resume(Child&c){must(ResumeThread(c.thread.h)==1,"resume");c.thread.reset();}
static DWORD exit_code(HANDLE process,DWORD maxMs=12000){
 must(WaitForSingleObject(process,maxMs)==WAIT_OBJECT_0,"process did not exit");
 DWORD code=0;must(GetExitCodeProcess(process,&code),"read exit");return code;
}
static void waitflag(volatile LONG&flag,HANDLE process){
 for(int i=0;i<1000;i++){
  if(read(flag))return;
  const DWORD r=WaitForSingleObject(process,10);
  if(r==WAIT_OBJECT_0)throw runtime_error("fixture stopped before handshake: "+to_string(exit_code(process)));
  must(r==WAIT_TIMEOUT,"handshake wait");
 }
 throw runtime_error("handshake timeout");
}
static bool pin(const Frame&f){
 if(!f.parent||!f.owner)return false;
 const HANDLE self=GetCurrentProcess();
 return GetProcessId(f.parent)==f.owner && creator(GetCurrentProcessId())==f.owner &&
        birth(f.parent)==f.birth && f.birth<=birth(self) &&
        image(f.parent)==image(self) && WaitForSingleObject(f.parent,0)==WAIT_TIMEOUT;
}
static int guardian(Frame f,Board&b){
 // Never reopen a PID as authority; the trusted host passes only a limited,
 // already-open self handle. Stamp and immediate-parent ID are checked too.
 Handle parent(f.parent);
 must(parent.h&&SetHandleInformation(parent.h,HANDLE_FLAG_INHERIT,0),"private launch owner");
 if(!pin(f)){setstate(b.refusal);return refused;}
 setstate(b.ownerPinned);
 Handle job;create_job(job,2);
 Child worker;
 Frame internal=f;internal.parent=nullptr;internal.owner=0;internal.birth=0;
 start(worker,L"--worker",internal,job.h);
 setstate(b.worker,LONG(worker.id));
 setstate(b.armed);
 if(f.mode==Mode::LostBeforeResume){
    must(WaitForSingleObject(parent.h,8000)==WAIT_OBJECT_0,"owner death preflight");
 }
 // Never let a suspended task start after a failed identity or exit check.
 if(WaitForSingleObject(parent.h,0)!=WAIT_TIMEOUT){
   job.reset();exit_code(worker.process.h,4000);setstate(b.reaped);return 0;
 }
 resume(worker);setstate(b.spawned);
 // Parent first: if both have signaled, owner loss wins over candidate success.
 HANDLE waitset[]={parent.h,worker.process.h};
 auto which=WaitForMultipleObjects(2,waitset,FALSE,15000);
 if(which==WAIT_OBJECT_0||WaitForSingleObject(parent.h,0)==WAIT_OBJECT_0){
  job.reset();exit_code(worker.process.h,4000);setstate(b.reaped);return 0;
 }
 must(which==WAIT_OBJECT_0+1,"no live child result");
 must(exit_code(worker.process.h)==0,"child refusal");
 must(WaitForSingleObject(parent.h,0)==WAIT_TIMEOUT,"owner lost on commit");
 setstate(b.finished);return 0;
}
static int role(const string&name){
 Frame f{};DWORD bytes=0;
 HANDLE in=GetStdHandle(STD_INPUT_HANDLE);
 must(GetFileType(in)==FILE_TYPE_PIPE&&ReadFile(in,&f,sizeof(f),&bytes,nullptr)&&
      bytes==sizeof(f)&&f.code==magic&&f.mode<=Mode::LostBeforeResume,"private startup frame");
 Mapping status(f.board);auto&b=*status.ptr;
 if(name=="--host"){
  f.owner=GetCurrentProcessId();f.birth=birth(GetCurrentProcess());
  Handle parent(OpenProcess(SYNCHRONIZE|PROCESS_QUERY_LIMITED_INFORMATION,TRUE,f.owner));
  must(parent.h,"restricted process handle");f.parent=parent.h;
  if(f.mode==Mode::BadPID)f.owner^=1;
  if(f.mode==Mode::BadStart)f.birth^=1;
  Child child;start(child,L"--guardian",f);setstate(b.guard,LONG(child.id));resume(child);
  return int(exit_code(child.process.h,20000));
 }
 if(name=="--guardian")return guardian(f,b);
 if(name=="--worker"){
  must(!f.parent&&read(b.worker)==LONG(GetCurrentProcessId()),"worker pin");
  Child child;start(child,L"--leaf",f);setstate(b.leaf,LONG(child.id));resume(child);
  return int(exit_code(child.process.h,20000));
 }
 if(name=="--leaf"){
  must(!f.parent&&read(b.leaf)==LONG(GetCurrentProcessId()),"leaf pin");
  setstate(b.ready);
  return WaitForSingleObject(f.release,22000)==WAIT_OBJECT_0?0:88;
 }
 throw runtime_error("unknown role");
}
static void observe(Handle&child,DWORD id,DWORD expectedOwner,HANDLE outer){
 child.h=OpenProcess(SYNCHRONIZE|PROCESS_QUERY_LIMITED_INFORMATION,FALSE,id);
 BOOL member=FALSE;
 must(child.h&&creator(id)==expectedOwner&&GetProcessId(child.h)==id&&
      image(child.h)==image(GetCurrentProcess())&&IsProcessInJob(child.h,outer,&member)&&member&&
      WaitForSingleObject(child.h,0)==WAIT_TIMEOUT,"observer lineage");
}
static void test(Mode mode,const char*label){
 SECURITY_ATTRIBUTES sa{sizeof(SECURITY_ATTRIBUTES),nullptr,TRUE};
 Handle board(CreateFileMappingW(INVALID_HANDLE_VALUE,&sa,PAGE_READWRITE,0,sizeof(Board),nullptr));
 Handle release(CreateEventW(&sa,TRUE,FALSE,nullptr));must(board.h&&release.h,"test handles");
 Mapping view(board.h);auto &b=*view.ptr;
 Handle outer;create_job(outer,5);
 Child host;Frame frame{magic,mode,board.h,release.h,nullptr,0,0};
 start(host,L"--host",frame,outer.h);resume(host);
 if(mode==Mode::BadPID||mode==Mode::BadStart){
  must(exit_code(host.process.h)==refused&&read(b.refusal)&&!read(b.worker)&&!read(b.ownerPinned),
       "wrong identity did not refuse before work");
  cout<<label<<" REFUSED_BEFORE_SPAWN\n";return;
 }
 waitflag(mode==Mode::LostBeforeResume?b.armed:b.ready,host.process.h);
 must(read(b.ownerPinned),"owner verification missing");
 Handle guard,worker,leaf;
 observe(guard,DWORD(read(b.guard)),host.id,outer.h);
 observe(worker,DWORD(read(b.worker)),DWORD(read(b.guard)),outer.h);
 if(mode!=Mode::LostBeforeResume)observe(leaf,DWORD(read(b.leaf)),DWORD(read(b.worker)),outer.h);
 auto t0=GetTickCount64();
 if(mode==Mode::Normal){
  must(SetEvent(release.h),"normal finish");
  must(exit_code(host.process.h)==0&&exit_code(guard.h)==0&&exit_code(worker.h)==0&&
       exit_code(leaf.h)==0&&read(b.finished)&&!read(b.reaped),"normal completion");
 }else{
  // Only this freshly created host's original process handle can be killed.
  must(TerminateProcess(host.process.h,97),"simulate abrupt host death");
  must(exit_code(host.process.h,4000)==97,"wrong host exit");
  must(exit_code(guard.h,5000)==0&&read(b.reaped)&&!read(b.finished),"guard did not stop on owner death");
  exit_code(worker.h,3000);
  if(leaf.h)exit_code(leaf.h,3000);
  if(mode==Mode::LostBeforeResume)must(!read(b.spawned)&&!read(b.leaf),"released orphan");
  must(WaitForSingleObject(release.h,0)==WAIT_TIMEOUT,"unintended normal release");
 }
 // All exit observations precede closure of the independent outer safety job.
 cout<<label<<" PASS "<<(GetTickCount64()-t0)<<" ms\n";
}
int main(int argc,char**argv){
 static_assert(sizeof(void*)==8);
 try{
  if(argc==2)return role(argv[1]);
  must(argc==1,"test takes no parameters");
  test(Mode::BadPID,"BAD_PID");test(Mode::BadStart,"BAD_CREATION_TIME");
  test(Mode::LostBeforeResume,"HOST_LOST_SUSPENDED");
  test(Mode::HostLost,"HOST_LOST_ACTIVE_TREE");
  test(Mode::Normal,"FRESH_RETRY");
  cout<<"PARENT_WATCHDOG_SYNTHETIC_ONLY_OK\n";return 0;
 }catch(const exception&e){cerr<<e.what()<<"\n";return 2;}
}
