import test from 'node:test'
import assert from 'node:assert/strict'
import {captureDrop,importBatch} from '../toyboxImport'

function directory(name:string,...pages:FileSystemEntry[][]){
  return {isDirectory:true,name,createReader:()=>({
    readEntries:(ok:(items:FileSystemEntry[])=>void)=>ok(pages.shift()??[]),
  })} as unknown as FileSystemDirectoryEntry
}
function entry(name:string, broken=false){
  return {name,isDirectory:false,isFile:true,file:(ok:FileCallback,bad:ErrorCallback)=>
    broken?bad(new DOMException('locked')):ok(new File([name],name))} as unknown as FileSystemFileEntry
}
const scan=()=>{}
test('all directory pages, lazy reads, relative paths, recoverable file errors',async()=>{
  const folder=directory('library',Array.from({length:100},(_,i)=>entry(i+'.STL')),
    [directory('nested',[entry('locked.stl',true),entry('dup.stl'),entry('ignore.jpg')])])
  const issues:string[]=[]
  let i=0
  const total=await importBatch([folder],new AbortController().signal,scan,p=>issues.push(p),
    async({file,sourcePath},index,total)=>{
      assert.equal(await file.text(),file.name)
      assert.equal(total,102)
      assert.equal(sourcePath,index===101?'library/nested/dup.stl':'library/'+i+'.STL')
      i++
    })
  assert.equal(total,102)
  assert.equal(i,101)
  assert.deepEqual(issues,['library/nested/locked.stl'])
})
test('cancellation stops the queue immediately, even during discovery',async()=>{
  const files=Array.from({length:200},(_,i)=>new File([],i+'.stl'))
  for(const discovery of [true,false]){
    const controller=new AbortController()
    let calls=0
    await assert.rejects(importBatch(files,controller.signal,n=>{if(discovery&&n)controller.abort()},
      ()=>assert.fail(),async()=>{calls++;controller.abort()}),{name:'AbortError'})
    assert.equal(calls,discovery?0:1)
  }
})
test('native handles captured during dispatch; fallback files survive drag store cleanup',async()=>{
  const file=new File(['raw'],'test.STL')
  const roots=captureDrop({items:[{kind:'file',webkitGetAsEntry:()=>null,getAsFile:()=>file}]} as unknown as DataTransfer)
  assert.deepEqual(roots,[file])
  assert.deepEqual(captureDrop({files:[file]} as unknown as DataTransfer),[file])
})
