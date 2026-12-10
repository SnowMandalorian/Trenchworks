import assert from 'node:assert/strict'
import {test} from 'node:test'
import {ironFrontier,duplicate} from '../src/battlefield/frontier'
import {customize,frontierOutskirts} from '../src/battlefield/customize'
import {tileFor,loadBoard,saveBoard,inspectSeams} from '../src/battlefield/model'
test('source copy, sibling, source/card turns and existing snapshots survive edit/reopen',()=>{
 const b=ironFrontier(),first=b.cards[0],sibling=duplicate(b,first)!,old=saveBoard(b),opts={seed:123,wear:.12,wallStyle:'Timber revetment' as const}
 b.sources[0].project.tile.turn=1
 const n=customize(b,first,opts),edited=n.cards[0]
 assert.equal(tileFor(n,edited).turn,3);assert.equal(edited.turn,2);assert.equal(tileFor(n,sibling).seed,55)
 assert.equal(tileFor(n,edited).seed,123);assert.equal(tileFor(b,first).seed,55);assert.equal(n.sources.length,b.sources.length+1)
 assert.deepEqual(loadBoard(saveBoard(n)),n);assert.equal(loadBoard(old).cards.length,7)
 assert.equal(customize(n,edited,opts),n)
 const reused=customize(n,sibling,opts);assert.equal(reused.sources.length,n.sources.length);assert.equal(reused.cards.at(-1)?.key,edited.key)
 for(const seed of [NaN,.5,-1,2**32])assert.throws(()=>customize(b,first,{...opts,seed}))
})
test('Outskirts is an independent eight-card variant with two closed scenic pieces',()=>{
 const b=frontierOutskirts();assert.equal(b.cards.length,8);assert.equal(b.cards.filter(c=>tileFor(b,c).shape==='No Man’s Land').length,2);assert.deepEqual(inspectSeams(b),{checked:10,issues:[]});assert.equal(ironFrontier().cards.length,6)
})
