import assert from 'node:assert/strict';
import {test} from 'node:test';
import {validateMiniatureEvidence as check} from './miniatureEvidence.mjs';
const A='a'.repeat(64), B='b'.repeat(64);
const settings={printer:'Bambu Lab A1',nozzleMm:0.2,layerMm:0.06,process:'0.06mm High Quality',automaticSupports:false,authoredSupports:true};
function fixture(model) {
  const files=Object.fromEntries(['prior.3mf','candidate.3mf','audited.3mf','source.stl','result.json','plate_1.gcode','effective-settings.json','final_3mf_audit_summary.json','contact-table.json','audit-script'].map(n=>[n,{bytes:17,sha256:A}]));
  const historicalIds=Array.from({length:140},(_,i)=>'tip-'+i);
  return {model,files,settings:{...settings},expected:{sourceSha256:A,modelSha256:A},slice:{modelSha256:A,settingsSha256:A,resultSha256:A,gcodeSha256:A,warnings:['floating region']},audit:{inputSha256:A,outputSha256:A,scriptSha256:A,tableSha256:A,receiptSha256:A,version:'fixture-v1',historicalIds,contacts:historicalIds.map(id=>({id,distanceMm:0.31}))}};
}
test('completion preserves warnings and never approves either miniature',()=>{
 for(const model of ['combat-engineer','sniper-priest'])assert.deepEqual(check(fixture(model)),{complete:true,issues:[],warnings:['floating region'],printApproved:false});
});
test('Combat Engineer lists missing/mismatched files and process',()=>{
 const x=fixture('combat-engineer');delete x.files['result.json'];x.files['prior.3mf'].sha256=B;x.settings.automaticSupports=true;
 const r=check(x);assert.equal(r.complete,false);assert.match(r.issues.join('\n'),/Missing result.json.*|Prior versus candidate/s);assert.equal(r.issues.length,4);
});
test('Sniper Priest rejects duplicated/wrong contacts and audit source mismatch',()=>{
 const x=fixture('sniper-priest');x.audit.contacts[0].id=x.audit.contacts[1].id;x.audit.inputSha256=B;
 const r=check(x);assert.equal(r.complete,false);assert.match(r.issues.join('\n'),/140-contact table/);assert.equal(r.issues.length,2);
});
test('rejects unknown or malformed receipts',()=>{
 assert.equal(check({model:'__proto__'}).complete,false);
 assert.equal(check({model:'combat-engineer'}).complete,false);
});
