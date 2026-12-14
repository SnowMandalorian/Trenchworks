import assert from 'node:assert/strict'
import test from 'node:test'
import {catalogParts} from '../catalog'
import {matches, shapeOf} from '../shelfFilter'
import {raster, width, height} from '../shelfRaster'
import type {AssetData} from '../assets'

function extents(x:number,y:number,z:number): AssetData['bounds'] {
  return {min:[-1,3,-5],max:[x-1,y+3,z-5]}
}

test('Shape filter uses original Z-up dimensions, not assigned category or sampled vertices', () => {
  assert.equal(shapeOf(extents(20,25,100)), 'Tall')
  assert.equal(shapeOf(extents(90,6,3)), 'Long')
  assert.equal(shapeOf(extents(6,90,3)), 'Long')
  assert.equal(shapeOf(extents(80,75,5)), 'Flat')
  assert.equal(shapeOf(extents(8,6,7)), 'Compact')
})

test('Search intersects normalized creator, category, collection, tags and filename', () => {
  const a = {bounds:extents(5,5,1),name:'Wall-Corner.stl', creator:'Ana López',
    catalog:{title:'Old stone',category:'Trench-system',tags:['carved'],collections:['Gallery']}}
  assert(matches(a,'lopez CORNER Stone trench system Gallery CARVED', 'Flat',''))
  assert(!matches(a,'lopez lantern', '', ''))
  assert(matches(a,'lopez lantern', '', 'Lanterns'))
  assert(!matches(a,'lopez', 'Tall', ''))
})

test('Catalog metadata stays bounded and does not pull in external thumbnail or scene', async () => {
  const row = {file:'some/path/file.stl',hash:'1'.repeat(64),size:3,creator:' Artist ',
    sourceUrl:'https://name:password@example.invalid/', thumbnail:'bad',title:'X'.repeat(500),
    tags:['name',31,null,{},'name','  ', 'other'], collections:'invalid',category:false}
  const header = new TextEncoder().encode(JSON.stringify({format:'iron-foundry/1',rows:[row],scene:{}}))
  const size = new ArrayBuffer(4)
  new DataView(size).setUint32(0,header.length,true)
  const [part] = await catalogParts(new File([size,header,'ABC'],'mock.iron.bin'))
  assert.equal(part.file.name,'file.stl')
  assert.equal(await part.file.text(),'ABC')
  assert.equal(part.sourceUrl,undefined)
  assert.equal(part.creator,'Artist')
  assert.equal('thumbnail' in part || 'scene' in part,false)
  assert.deepEqual(part.catalog,{title:'X'.repeat(200),category:undefined,tags:['name','other'],collections:[]})
})

test('Shaded preview has distinct face tones and depth, irrespective of face order', () => {
  const a=[0,0,0, 1,0,0, 0,0,1], b=[0,0,0, 0,1,0, 0,0,1]
  const bounds: AssetData['bounds']={min:[0,0,0],max:[1,1,1]}
  const preview = new Float32Array([...a,...b])
  const image = raster({preview,bounds})
  assert.deepEqual(image,raster({preview:new Float32Array([...b,...a]),bounds}))
  assert.equal(image.length, width*height*4)
  assert(new Set(image.filter((_,i)=>i%4===0)).size>=3)
  assert.deepEqual([...preview],[...a,...b])
})
