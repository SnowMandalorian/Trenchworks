import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseSourceCatalog,SOURCE_CATALOG_MAX_CHARS} from '../toyboxSourceCatalog'
const head='asset_id,sha256,size_bytes,source_format,original_model_name,creator,category,source_url,design_family,filename'
const key=(c:string)=>c.repeat(64)
const row=(id:string, sha:string, ext='STL')=>[id,key(sha),134,ext,'"Wall, ""left"""','"Artist\nStudio"','Scenery',
  'https://example.test/artist','Collection','"folder/wall.stl"'].join(',')
test('links validated metadata by hash and bytes, exposes names without file paths',()=>{
  const catalog=parseSourceCatalog('\ufeff'+head+'\r\n'+row('MODEL-1','b')+'\r\n'+row('MODEL-2','c','glb'))
  assert.equal(catalog.accepted,1)
  assert.equal(catalog.skipped,1)
  assert.equal(catalog.rows[0].filename,'wall.stl')
  assert.equal(catalog.rows[0].byteLength,134)
  assert.equal(catalog.rows[0].hash,key('b'))
  assert.equal(catalog.lookup(key('b'),135),undefined)
  const matched=catalog.lookup(key('b'),134)!
  assert.equal(matched.creator,'Artist Studio')
  assert.equal(matched.catalog.title,'Wall, "left"')
  matched.catalog.title='changed'
  assert.equal(catalog.lookup(key('b'),134)!.catalog.title,'Wall, "left"')
})
test('quarantines mismatched identifiers and conflicting provenance, even if an old claim reappears',()=>{
  const catalog=parseSourceCatalog([head,row('a','a'),row('a','b'),row('z','a'),row('other','c'),row('other','c')].join('\n'))
  assert.equal(catalog.conflicts,2)
  assert.equal(catalog.accepted,1)
  assert.equal(catalog.lookup(key('a'),134),undefined)
})
test('rejects invalid catalog, size bound and malformed quotes; omits unsafe URL',()=>{
  assert.throws(()=>parseSourceCatalog('unexpected,header'),/Battlefield Foundry/)
  assert.throws(()=>parseSourceCatalog(head+'\n"open'),/unterminated/)
  assert.throws(()=>parseSourceCatalog('x'.repeat(SOURCE_CATALOG_MAX_CHARS+1)),/too large/)
  assert.equal(parseSourceCatalog(head+'\n'+row('a','a').replace('https://example.test/artist','javascript:alert(1)'))
    .lookup(key('a'),134)?.sourceUrl,undefined)
})
