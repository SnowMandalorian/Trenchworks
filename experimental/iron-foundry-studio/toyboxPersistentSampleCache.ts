// Derived pixels only. An identity match is not proof of current source bytes.
// Caller must authorize the current native grant/revision before each lookup.
export type PersistentSampleKey = {grant:string; id:string; size:number; mtimeMs:number; recipe:string}
export type PersistentPixels = {width:number; height:number; bytes:Uint8Array}
type Entry = PersistentPixels & {key:string; digest:string; created:number}
const STORE='samples'
const MAX_ITEM=1024*1024
function identity(key: PersistentSampleKey) {
  const labels=[key.grant,key.id,key.recipe]
  if(labels.some(s=>typeof s!=='string'||!s||s.length>256) ||
    !Number.isSafeInteger(key.size)||key.size<=0||!Number.isFinite(key.mtimeMs))return
  return JSON.stringify([key.grant,key.id,key.size,key.mtimeMs,key.recipe])
}
function valid(p: PersistentPixels|undefined|null):p is PersistentPixels {
  return !!p&&Number.isInteger(p.width)&&Number.isInteger(p.height)&&p.width>0&&p.height>0&&
    p.width<=512&&p.height<=512&&p.bytes instanceof Uint8Array&&
    p.bytes.byteLength===p.width*p.height*4&&p.bytes.byteLength<=MAX_ITEM
}
async function digest(key:string,p:PersistentPixels) {
  const meta=new TextEncoder().encode(JSON.stringify([key,p.width,p.height]))
  const bytes=new Uint8Array(meta.length+p.bytes.length)
  bytes.set(meta);bytes.set(p.bytes,meta.length)
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('')
}
function request<T>(r:IDBRequest<T>):Promise<T>{
  return new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})
}
export function createPersistentSampleCache({name='ifs-local-sample-cache-v1',maxEntries=24,maxBytes=8*1024*1024}={}) {
  const entries=Math.max(1,Math.min(24,Number.isFinite(maxEntries)?Math.floor(maxEntries):24))
  const limit=Math.max(1,Math.min(8*1024*1024,Number.isFinite(maxBytes)?Math.floor(maxBytes):8*1024*1024))
  let revision=0
  async function using<T>(fn:(db:IDBDatabase)=>Promise<T>,fallback:T):Promise<T>{
    let db:IDBDatabase|undefined
    try{
      const open=indexedDB.open(name,1)
      open.onupgradeneeded=()=>open.result.createObjectStore(STORE,{keyPath:'key'})
      db=await request(open)
      return await fn(db)
    }catch{return fallback}finally{db?.close()}
  }
  return {
    async get(key:PersistentSampleKey):Promise<PersistentPixels|undefined>{
      const k=identity(key), before=revision;if(!k)return
      return using<PersistentPixels|undefined>(async db=>{
        const row:Entry|undefined=await request(db.transaction(STORE).objectStore(STORE).get(k))
        if(!row||row.key!==k||!valid(row)||row.bytes.length>limit||
          await digest(k,row)!==row.digest||before!==revision)return
        return {width:row.width,height:row.height,bytes:row.bytes}
      },undefined)
    },
    async put(key:PersistentSampleKey,pixels:PersistentPixels):Promise<boolean>{
      const k=identity(key),before=revision
      if(!k||!valid(pixels)||pixels.bytes.byteLength>limit)return false
      const {width,height}=pixels,bytes=Uint8Array.from(pixels.bytes)
      const row:Entry={key:k,width,height,bytes,digest:'',created:Date.now()}
      try{row.digest=await digest(k,row)}catch{return false}
      return using(db=>new Promise<boolean>((resolve,reject)=>{
        if(before!==revision){resolve(false);return}
        const tx=db.transaction(STORE,'readwrite'), store=tx.objectStore(STORE)
        tx.oncomplete=()=>resolve(true);tx.onabort=tx.onerror=()=>reject(tx.error)
        const req=store.getAll()
        req.onsuccess=()=>{
          // FIFO eviction, one transaction keeps concurrent writers within budget.
          const old=(req.result as Entry[]).filter(r=>r.key!==k).sort((a,b)=>a.created-b.created)
          let count=1,total=bytes.length
          for(const item of old.reverse()){
            if(!valid(item)||count>=entries||total+item.bytes.length>limit)store.delete(item.key)
            else {count++;total+=item.bytes.length}
          }
          store.put(row)
        }
      }),false)
    },
    async clear():Promise<boolean>{
      revision++
      return using(db=>new Promise<boolean>((resolve,reject)=>{
        const tx=db.transaction(STORE,'readwrite')
        tx.oncomplete=()=>resolve(true);tx.onabort=tx.onerror=()=>reject(tx.error)
        tx.objectStore(STORE).clear()
      }),false)
    }
  }
}
