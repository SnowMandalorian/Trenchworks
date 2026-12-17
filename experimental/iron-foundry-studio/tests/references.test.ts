import test from 'node:test'
import assert from 'node:assert/strict'
import {references,roundBase} from '../referenceData'
import {referenceAsset,isReference} from '../references'
import {createHistory,layoutKey,type SavedScene} from '../storage'

test('14 view-only singletons, measured extents, centered and grounded in millimeters',()=>{
  assert.equal(new Set(references.map(r=>r.hash)).size,14)
  assert.deepEqual(references.filter(roundBase).map(r=>r.width),[25,25,50,32,32,40,80,90])
  for(const r of references){
    assert.ok(isReference(r.hash))
    assert.ok(r.note && r.sources.length && r.sources.every(url=>new URL(url).protocol==='https:'))
    const a=referenceAsset(r.hash)!
    assert.equal(a,referenceAsset(r.hash))
    assert.ok(!('bytes' in a) && a.byteLength===0)
    assert.ok(a.triangles>0 && a.triangles<5000 && a.preview.length===9*a.triangles)
    for(let i=0;i<3;i++){
      const values=a.preview.filter((_,n)=>n%3===i)
      assert.ok(Math.abs(Math.min(...values)-a.bounds.min[i])<.0001,r.name+' axis '+i+' min')
      assert.ok(Math.abs(Math.max(...values)-a.bounds.max[i])<.0001,r.name+' axis '+i+' max')
    }
    if(roundBase(r)){
      for(let i=0;i<a.preview.length;i+=3)
        assert.ok(Math.hypot(a.preview[i],a.preview[i+1])<=r.width/2+.0001,r.name)
    }
  }
})

test('reference identity survives undo, rejects malformed unknown or rescaled proxies',()=>{
  const p:SavedScene['pieces'][number]={id:'a',hash:'reference:guard',scale:1,position:[0,0,11],rotation:30,mirror:false}
  const scene:SavedScene={version:1,pieces:[p],favoriteHashes:[]}
  const h=createHistory(scene)
  h.commit({...scene,pieces:[{...p,locked:true}]})
  assert.deepEqual(h.undo(),scene)
  assert.equal(h.redo()?.pieces[0].locked,true)
  for(const edit of [{hash:'reference:unknown'},{hash:'reference:'},{scale:2},{mirror:true},{group:'x'},{locked:'no'}])
    assert.throws(()=>layoutKey([{...p,...edit} as typeof p],'stored'))
  assert.throws(()=>createHistory({...scene,favoriteHashes:[p.hash]}))
  assert.equal(referenceAsset('a'.repeat(64)),undefined)
})
