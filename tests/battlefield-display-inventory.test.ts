import test from 'node:test'
import assert from 'node:assert/strict'
import {displayInventory,duplicate,inventory,ironFrontier,printLine} from '../src/battlefield/frontier'
import {frontierOutskirts,customize} from '../src/battlefield/customize'
import {saveBoard,loadBoard} from '../src/battlefield/model'
test('actual document IDs, first-source labels, orientations, quantities and cells stay exact',()=>{
 const display=displayInventory();let b=ironFrontier()
 const check=()=>{const expected=inventory(b),actual=display.rows(b)
   assert.deepEqual(actual,expected);assert.deepEqual(actual.map(g=>printLine(b,g)),expected.map(g=>printLine(b,g)))}
 check();const saved=saveBoard(b);check();assert.equal(saveBoard(b),saved)
 b.cards[0].turn=1;check();duplicate(b,b.cards[0]);check();b.cards.pop();check()
 const clone=structuredClone(b.sources[0]);clone.key='identical';clone.label='Different label';b.sources.push(clone)
 b.cards[0].key=clone.key;check();assert(display.rows(b).some(g=>g.source.label===clone.label))
 b=customize(b,b.cards[0],{seed:555,wear:.7,wallStyle:'Corrugated iron'});check()
 b=loadBoard(saved);check();b=frontierOutskirts();check()
 // Explicit library invalidation also handles same-array source changes.
 b.sources[0].project.tile.wear=.01;display.clear();check()
 b.sources[0].label='Renamed source';check()
})
