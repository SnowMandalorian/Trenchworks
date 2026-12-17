// Offline intake for normalized evidence receipts; no slicer invocation or approval.
// The caller must derive observed digests from the actual files and retain original evidence.
// Settings in this schema are normalized extractions, not raw Bambu config keys.
const SHA = /^[a-f0-9]{64}$/;
export function validateMiniatureEvidence(r) {
  const issues = [];
  const need = (ok, msg) => { if (!ok) issues.push(msg); };
  const names = {
    'combat-engineer': ['source.stl','prior.3mf','candidate.3mf','result.json','plate_1.gcode','effective-settings.json'],
    'sniper-priest': ['source.stl','audited.3mf','result.json','plate_1.gcode','effective-settings.json','final_3mf_audit_summary.json','contact-table.json','audit-script']
  };
  const own = (o, k) => o && Object.prototype.hasOwnProperty.call(o,k);
  if (!r || !own(names,r.model)) return {complete:false,issues:['Unknown miniature.'],printApproved:false};
  for (const name of names[r.model]) {
    const file = own(r.files,name) ? r.files[name] : null;
    if (!file) { issues.push('Missing '+name); continue; }
    need(Number.isSafeInteger(file.bytes)&&file.bytes>0,name+': empty or invalid byte count');
    need(typeof file.sha256==='string'&&SHA.test(file.sha256),name+': invalid SHA-256');
  }
  const hash = name => r.files?.[name]?.sha256;
  function match(field, expected, actual) {
    need(typeof expected==='string'&&SHA.test(expected)&&expected===actual,field+': missing or mismatched fingerprint');
  }
  const s = r.settings;
  need(s?.printer==='Bambu Lab A1'&&s?.nozzleMm===0.2&&s?.layerMm===0.06&&s?.process==='0.06mm High Quality', 'Effective settings must match A1 / 0.2 mm / 0.06 mm High Quality.');
  need(s?.automaticSupports===false&&s?.authoredSupports===true,'Expected authored supports and automatic supports off.');
  match('Slice model',r.slice?.modelSha256,hash(r.model==='combat-engineer'?'candidate.3mf':'audited.3mf'));
  for (const [field,name] of [['settingsSha256','effective-settings.json'],['resultSha256','result.json'],['gcodeSha256','plate_1.gcode']]) match('Slice '+field,r.slice?.[field],hash(name));
  need(Array.isArray(r.slice?.warnings)&&r.slice.warnings.every(w=>typeof w==='string'&&w.length>0),'Missing or malformed original slice warnings list.');
  if (r.model==='combat-engineer') {
    match('Prior versus candidate 3MF',hash('prior.3mf'),hash('candidate.3mf'));
    match('Recorded source',r.expected?.sourceSha256,hash('source.stl'));
    match('Recorded 3MF',r.expected?.modelSha256,hash('candidate.3mf'));
  } else {
    const a=r.audit;
    for (const [field,name] of [['inputSha256','source.stl'],['outputSha256','audited.3mf'],['scriptSha256','audit-script'],['tableSha256','contact-table.json'],['receiptSha256','final_3mf_audit_summary.json']]) match('Audit '+field,a?.[field],hash(name));
    need(typeof a?.version==='string'&&a.version.trim().length>0,'Missing audit script version.');
    const rows=a?.contacts, historical=a?.historicalIds;
    const id=x=>typeof x==='string'&&x.trim().length>0;
    const goodRows=Array.isArray(rows)&&rows.length===140&&rows.every(x=>id(x?.id)&&typeof x.distanceMm==='number'&&Number.isFinite(x.distanceMm)&&x.distanceMm>=0);
    const goodIds=Array.isArray(historical)&&historical.length===140&&historical.every(id)&&new Set(historical).size===140;
    need(goodRows&&goodIds&&new Set(rows.map(x=>x.id)).size===140&&historical.every(i=>rows.some(x=>x.id===i)),'Missing, duplicate or mismatched IDs/distances in the 140-contact table.');
  }
  return {complete:issues.length===0,issues, warnings:Array.isArray(r.slice?.warnings)?r.slice.warnings.slice():[], printApproved:false};
}
