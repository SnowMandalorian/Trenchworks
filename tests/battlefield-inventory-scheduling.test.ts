import test from 'node:test'
import assert from 'node:assert/strict'
import {inventoryDisplay} from '../src/battlefield/inventoryDisplay'
import {ironFrontier} from '../src/battlefield/frontier'
test('only newest result may display; one active and one trailing job; reset detaches old worker',()=>{
 const events:{status:string;lines:string[]}[]=[],workers:ReturnType<typeof fake>[]=[]
 function fake(){return {messages:[] as any[],terminated:false,onmessage:null as any,onerror:null as any,
  addEventListener(){},postMessage(m:any){this.messages.push(m)},terminate(){this.terminated=true}}}
 const d=inventoryDisplay((status,lines)=>events.push({status,lines}),()=>{const w=fake();workers.push(w);return w as unknown as Worker})
 const b=ironFrontier();d.update(b);const w=workers[0];assert.equal(events.at(-1)?.status,'pending')
 const first=w.messages[0];assert(first.sources);d.update(b);assert.equal(w.messages.length,1)
 b.cards[0].turn=1;d.update(b);b.cards[0].turn=0;d.update(b);assert.equal(w.messages.length,1)
 const send=(x:typeof w,seq:number,lines:string[])=>x.onmessage({data:{seq,lines}})
 send(w,first.seq,['stale']);assert.equal(w.messages.length,2);assert(!w.messages[1].sources)
 assert.equal(w.messages[1].cards[0].turn,0);assert(!events.some(e=>e.lines.includes('stale')))
 d.clear();const fresh=ironFrontier();d.update(fresh);assert(w.terminated);send(w,w.messages[1].seq,['old library']);assert(!events.some(e=>e.lines.length))
 const nw=workers[1];send(nw,nw.messages[0].seq,['fresh']);assert.deepEqual(events.at(-1),{status:'ready',lines:['fresh']})
 fresh.cards=[];d.update(fresh);assert.deepEqual(events.at(-1),{status:'ready',lines:[]})
})
test('failure removes stale inventory; only explicit retry resubmits without modifying original board',()=>{
 const statuses:string[]=[],b=ironFrontier(),original=JSON.stringify(b);const d=inventoryDisplay(s=>statuses.push(s),()=>{throw Error('unavailable')})
 d.update(b);d.update(b);assert.deepEqual(statuses,['pending','unavailable']);d.retry(b);assert.deepEqual(statuses,['pending','unavailable','pending','unavailable']);assert.equal(JSON.stringify(b),original)
})

test('messageerror and silent deadline terminate once, latch unavailable, isolate old callbacks, and recover only latest cards',()=>{
 const states:{s:string;lines:string[]}[]=[],workers:ReturnType<typeof fake>[]=[],timers:{cb:()=>void;cancelled:boolean}[]=[]
 function fake(){return {onmessage:null as any,onerror:null as any,onmessageerror:null as any,messages:[] as any[],ends:0,
 addEventListener(name:string,fn:()=>void){if(name==='messageerror')this.onmessageerror=fn},
 terminate(){this.ends++},postMessage(m:any){this.messages.push(m)}}}
 const b=ironFrontier(),d=inventoryDisplay((s,lines)=>states.push({s,lines}),()=>{const w=fake();workers.push(w);return w as unknown as Worker},
 cb=>{const t={cb,cancelled:false};timers.push(t);return ()=>{t.cancelled=true}})
 d.update(b);const first=workers[0];b.cards[0].turn=1;d.update(b);assert.equal(timers.length,1)
 first.onmessageerror();assert.equal(first.ends,1);assert(timers[0].cancelled);assert.equal(states.at(-1)?.s,'unavailable')
 first.onmessage({data:{seq:first.messages[0].seq,lines:['obsolete']}});timers[0].cb();d.update(b);assert.equal(workers.length,1)
 d.retry(b);const second=workers[1];d.retry(b);assert.equal(workers.length,2)
 assert.equal(second.messages[0].cards[0].turn,1);const old=second.messages[0].seq
 b.cards[0].turn=2;d.update(b);second.onmessage({data:{seq:old,lines:['old']}});assert.equal(second.messages.length,2)
 const fresh=second.messages[1].seq;timers[1].cb();second.onmessage({data:{seq:old,lines:['duplicate']}});assert.equal(states.at(-1)?.s,'pending')
 timers[2].cb();assert.equal(second.ends,1);assert.equal(states.at(-1)?.s,'unavailable')
 second.onmessage({data:{seq:fresh,lines:['late']}});d.update(b);assert.equal(workers.length,2)
 d.retry(b);const last=workers[2];last.onmessage({data:{seq:last.messages[0].seq,lines:['correct']}});assert(timers[3].cancelled)
 timers[3].cb();assert.deepEqual(states.at(-1),{s:'ready',lines:['correct']})
 b.cards[0].turn=3;d.update(b);d.clear();d.update(ironFrontier());timers[4].cb();last.onerror()
 assert.equal(states.at(-1)?.s,'pending');assert(states.every(x=>x.lines.length===0||x.lines[0]==='correct'));d.clear()
})
