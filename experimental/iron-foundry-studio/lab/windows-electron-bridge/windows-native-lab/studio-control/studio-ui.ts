// Disposable Windows integration test UI; not part of the packaged application.
type Pose={id:string;hash:string;position:[number,number,number];scale:number;rotation:number;mirror:boolean};
type Scope={revision:number;parts:null|Array<Omit<Pose,'hash'>&{sha256:string}>};
type Host={
  observe(s:Scope):Promise<{status:string;eligible?:boolean}>;
  run():Promise<{status:string}>;
  save():Promise<{status:string}>;
};
export function mountWindowsFixture(root:HTMLElement,read:()=>{revision:number;parts:[Pose,Pose]|null;busy:boolean}){
 const api=(window as Window&{ifsWinStudioFixture?:Host}).ifsWinStudioFixture;
 if(!api)return ()=>{};
 const panel=document.createElement('section');panel.id='win-fixture';
 const status=document.createElement('p');status.id='win-fixture-status';
 const start=document.createElement('button');start.id='win-fixture-join';start.textContent='Test pinned synthetic Join';
 const save=document.createElement('button');save.id='win-fixture-save';save.textContent='Save synthetic working copy';
 panel.append(status,start,save);root.append(panel);
 let key='',epoch=0,active=false,eligible=false,held=false,busy=false;
 function draw(){start.disabled=!eligible||held||active||busy;save.disabled=active||busy;save.hidden=!held;}
 async function attempt(op:()=>Promise<{status:string}>,hold:boolean){
   const initial=epoch;
   active=true;draw();status.textContent='Host pending';
   let reply:{status:string};
   try{reply=await op();}catch{reply={status:'refused'};}
   if(initial!==epoch)return;
   active=false;held=hold&&reply.status==='held';status.textContent=reply.status;draw();
 }
 start.onclick=()=>{if(!start.disabled)void attempt(()=>api.run(),true);};
 save.onclick=()=>{if(!save.disabled&&held)void attempt(()=>api.save(),false);};
 return ()=>{
   const current=read();panel.hidden=!current.parts;busy=current.busy;
   const scope:Scope={revision:current.revision,parts:current.parts?.map(p=>({
      id:p.id,sha256:p.hash,position:[...p.position],scale:p.scale,rotation:p.rotation,mirror:p.mirror,
   }))??null};
   const next=JSON.stringify(scope);
   if(next!==key){
     key=next;const initial=++epoch;eligible=false;held=false;active=false;
     status.textContent='Observing fixture scope';
     void api.observe(scope).then(reply=>{
       if(initial!==epoch)return;
       eligible=reply.status==='observed'&&Boolean(reply.eligible);
       status.textContent=eligible?'Fixture ready':'Outside fixture scope';draw();
     },()=>{if(initial===epoch){status.textContent='Host unavailable';draw();}});
   }
   draw();
 };
}
