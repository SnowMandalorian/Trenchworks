import assert from 'node:assert/strict'
import test from 'node:test'
import {CATEGORY_AUDIT_LIMIT,CATEGORY_LIMIT,categoryChange,decodeCategoryLedger} from '../toyboxSavedCategories'

const row=(n=0)=>({hash:n.toString(16).padStart(64,'0'),from:'Unclassified',category:'Trenches & fortifications',rule:'Name: trench'})
const reload=(ledger:ReturnType<typeof decodeCategoryLedger>)=>decodeCategoryLedger(JSON.stringify({version:1,...ledger}))

test('applied category and an explicit later Undo round trip together',()=>{
  const first=row()
  const applied=reload(categoryChange(decodeCategoryLedger(null),'applied',first))
  assert.deepEqual(applied.overrides,[first])
  assert.deepEqual(applied.audit,[{...first,event:'applied'}])
  const undone=reload(categoryChange(applied,'undone',first))
  assert.deepEqual(undone.overrides,[])
  assert.deepEqual(undone.audit,[{...first,event:'applied'},{...first,event:'undone'}])
})

test('ledger caps audit without dropping active overrides or their Undo',()=>{
  let state=decodeCategoryLedger(null)
  for(let i=0;i<CATEGORY_LIMIT;i++)state=categoryChange(state,'applied',row(i))
  state=reload(state)
  assert.equal(state.overrides.length,CATEGORY_LIMIT)
  assert.equal(state.audit.length,CATEGORY_AUDIT_LIMIT)
  assert.throws(()=>categoryChange(state,'applied',row(CATEGORY_LIMIT)),/full/)
  assert.equal(categoryChange(state,'undone',row(0)).overrides.length,CATEGORY_LIMIT-1)
})

test('invalid or changed persisted data cannot silently replace current categories',()=>{
  const first=row()
  const ledger=categoryChange(decodeCategoryLedger(null),'applied',first)
  assert.throws(()=>categoryChange(ledger,'undone',{...first,category:'Infantry'}),/changed/)
  assert.throws(()=>categoryChange(ledger,'applied',first),/already/)
  assert.throws(()=>categoryChange(ledger,'applied',{...row(1),category:'Unclassified'}),/could not/)
  assert.throws(()=>decodeCategoryLedger('{"version":2,"overrides":[],"audit":[]}'),/verified/)
  assert.throws(()=>reload({...ledger,overrides:[first,first]}),/verified/)
  assert.throws(()=>reload({...ledger,audit:[{...first,event:'rejected'} as never]}),/verified/)
})
