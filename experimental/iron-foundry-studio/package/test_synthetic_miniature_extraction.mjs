import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { extractSyntheticMiniatureEvidence as extract } from './syntheticMiniatureExtraction.mjs';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = (format, data) => Buffer.from(JSON.stringify({format,complete:true,...data}));
const warning = 'Synthetic fixture: floating regions';
function fixture(model) {
  const files = {'source.stl':Buffer.from('synthetic source stub')};
  const geometry=Buffer.from('synthetic model stub');
  if (model==='combat-engineer') files['prior.3mf']=files['candidate.3mf']=geometry;
  else {
    files['audited.3mf']=geometry;
    files['audit-script']=Buffer.from('synthetic script stub');
    const ids=Array.from({length:140},(_,i)=>'tip-'+i);
    files['contact-table.json']=json('ifs-synthetic-contacts-v1',{contacts:ids.map(id=>({id,distanceMm:0.1}))});
    files['final_3mf_audit_summary.json']=json('ifs-synthetic-audit-v1',{inputSha256:hash(files['source.stl']),
      outputSha256:hash(geometry),scriptSha256:hash(files['audit-script']),tableSha256:hash(files['contact-table.json']),version:'fixture',historicalIds:ids});
  }
  files['effective-settings.json']=json('ifs-synthetic-settings-v1',{settings:{printer:'Bambu Lab A1',nozzleMm:0.2,layerMm:0.06,process:'0.06mm High Quality',automaticSupports:false,authoredSupports:true}});
  const modelSha256=hash(geometry),settingsSha256=hash(files['effective-settings.json']);
  files['plate_1.gcode']=Buffer.from('; IFS-SYNTHETIC-GCODE-V1\n; model='+modelSha256+'\n; settings='+settingsSha256+'\nG90\n; IFS-END\n');
  files['result.json']=json('ifs-synthetic-result-v1',{modelSha256,settingsSha256,gcodeSha256:hash(files['plate_1.gcode']),warnings:[warning]});
  return {files,expected:{modelSha256,sourceSha256:hash(files['source.stl'])}};
}
for (const model of ['combat-engineer','sniper-priest']) test(model+' extraction to intake; warnings survive without approval',()=>{
  const {files,expected}=fixture(model);
  const r=extract(model,files,expected);
  assert.equal(r.complete,true,JSON.stringify(r.issues));
  assert.deepEqual(r.warnings,[warning]);
  assert.equal(r.printApproved,false);
});
test('truncated synthetic G-code is rejected and warnings preserved',()=>{
  const model='combat-engineer',{files,expected}=fixture(model);
  files['plate_1.gcode']=files['plate_1.gcode'].subarray(0,-8);
  const r=extract(model,files,expected);
  assert.equal(r.complete,false);assert.match(r.issues[0],/truncated/);assert.deepEqual(r.warnings,[warning]);
});
test('malformed contact JSON is rejected and warnings preserved',()=>{
  const model='sniper-priest',{files}=fixture(model);
  files['contact-table.json']=Buffer.from('{');
  const r=extract(model,files);
  assert.equal(r.complete,false);assert.match(r.issues[0],/contact-table.json.*malformed/);assert.deepEqual(r.warnings,[warning]);
});
test('changed G-code with otherwise valid shape and changed evidence cannot qualify',()=>{
  const model='combat-engineer',{files,expected}=fixture(model);
  files['plate_1.gcode']=files['plate_1.gcode'].subarray(0,-1);
  const r=extract(model,files,expected);
  assert.equal(r.complete,false);assert.match(r.issues.join(' '),/gcodeSha256.*mismatched/);assert.equal(r.printApproved,false);
});
