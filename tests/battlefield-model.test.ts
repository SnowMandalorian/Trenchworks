import {test} from 'node:test'
import assert from 'node:assert/strict'
import {initialTile} from '../src/geometry/profile'
import {edgeSignature,tileFor,diagnose,loadBoard,saveBoard,type Board} from '../src/battlefield/model'
const t={...initialTile,props:[]}
function board():Board{return {sources:[{key:'a',label:'Corner',project:{tile:{...t,shape:'90° Corner'},assets:[]}}],cards:[{key:'a',col:0,row:0,turn:0},{key:'a',col:1,row:0,turn:0}]}}
test('canonical geometry and CCW rotation',()=>{
 const b=board(),card=b.cards[0]
 const open=()=>['N','E','S','W'].filter(s=>edgeSignature(tileFor(b,card),s as 'N').openings.length)
 assert.deepEqual(open(),['N','W']);card.turn=1;assert.deepEqual(open(),['S','W'])
 assert.deepEqual(edgeSignature(tileFor(b,card),'S').openings,[[-29,29]])
 card.turn=0;assert.equal(diagnose(b)[0].reason,'Channel edges do not line up');card.turn=2;assert.deepEqual(diagnose(b),[])
 assert.equal(b.sources[0].project.tile.turn,0)
})
test('compares widths, height and optional sockets separately',()=>{
 const b=board();b.sources.push({key:'b',label:'Altered',project:{tile:{...t,size:150,width:60,height:40,sockets:false},assets:[]}})
 b.cards[0].turn=2;b.cards[1].key='b';assert.equal(diagnose(b).length,4)
})
test('board roundtrip includes project; experimental v0 migrates; malformed files rejected',()=>{
 const b=board(),s=saveBoard(b);assert.deepEqual(loadBoard(s),b)
 const doc=JSON.parse(s);doc.version=0;delete doc.cards[0].turn;assert.equal(loadBoard(JSON.stringify(doc)).cards[0].turn,0)
 for(const change of [(x:any)=>x.version=9,(x:any)=>x.cards.push(x.cards[0]),(x:any)=>x.cards[0].key='missing',(x:any)=>x.cards[0].turn=4,(x:any)=>x.cards[0].row=-1,(x:any)=>x.sources[0].document='{}']){
    const x=JSON.parse(s);change(x);assert.throws(()=>loadBoard(JSON.stringify(x)))
 }
})
test('count actual shared edges once, distinguish no evidence from success and disagreement', async()=>{
 const {inspectSeams,seamReport}=await import('../src/battlefield/model')
 const b=board();b.cards[1].col=2
 assert.equal(inspectSeams(b).checked,0);assert.match(seamReport(b),/^0 seams compared. Place two/);assert.doesNotMatch(seamReport(b),/no .*mismatch/i)
 b.cards[1].col=1;assert.equal(inspectSeams(b).checked,1);assert.match(seamReport(b),/^1 seam compared.*do not line up/)
 b.cards[0].turn=2;assert.match(seamReport(b),/^1 seam compared. No digital edge mismatches/)
 b.cards.push({...b.cards[0],row:1},{...b.cards[1],row:1});assert.equal(inspectSeams(b).checked,4)
})
test('Iron Frontier covers all seven shared edges, duplicates into a free cell and respects config/rotation inventory',async()=>{
 const {ironFrontier,inventory,duplicate}=await import('../src/battlefield/frontier')
 const {inspectSeams}=await import('../src/battlefield/model')
 const b=ironFrontier()
 assert.deepEqual(inspectSeams(b),{checked:7,issues:[]});assert.equal(inventory(b).length,6)
 const copy=duplicate(b,b.cards[0])!;assert.equal(copy.turn,b.cards[0].turn);assert.equal(inventory(b)[0].count,2)
 const p=b.sources[0];b.sources.push({...p,key:'copied'});copy.key='copied';assert.equal(inventory(b)[0].count,2)
 assert.deepEqual(loadBoard(saveBoard(b)),b)
})

test('sorted print manifest preserves cells/rotations/quantities even for different configs sharing a label',async()=>{
 const {ironFrontier,inventory,printLine,duplicate}=await import('../src/battlefield/frontier')
 const b=ironFrontier();b.sources[1].label=b.sources[0].label;const d=duplicate(b,b.cards[0])!
 const groups=inventory(b),lines=groups.map((g,i)=>printLine(b,g,(i+1)+'.stl'))
 assert.equal(d.col,3);assert.match(lines[0],/1.stl .*Ochre arches .*180° .*print 2 .*R1C1, R1C4/)
 assert.match(lines[1],/2.stl .*Ochre arches .*0° .*print 1 .*R1C2/)
 assert.equal(groups.length,6)
})
