// Synthetic fixture format only; this does not parse actual Bambu output.
import { createHash } from 'node:crypto';
import { validateMiniatureEvidence } from './miniatureEvidence.mjs';

const MODELS = {
  'combat-engineer': ['source.stl','prior.3mf','candidate.3mf'],
  'sniper-priest': ['source.stl','audited.3mf','final_3mf_audit_summary.json','contact-table.json','audit-script']
};
const sliceNames = ['result.json','plate_1.gcode','effective-settings.json'];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const HEX = /^[a-f0-9]{64}$/;
export function extractSyntheticMiniatureEvidence(model, raw, expected) {
  let warnings = [];
  try {
    if (!Object.hasOwn(MODELS, model)) throw Error('Unknown miniature.');
    function text(name) {
      const bytes = raw?.[name];
      if (!(bytes instanceof Uint8Array) || !bytes.byteLength) throw Error(name+': missing or empty.');
      if (bytes.byteLength > 1024*1024) throw Error(name+': exceeds synthetic fixture size limit.');
      try { return new TextDecoder('utf-8',{fatal:true}).decode(bytes); }
      catch { throw Error(name+': invalid UTF-8.'); }
    }
    function json(name, format) {
      const content = text(name);
      let item;
      try { item = JSON.parse(content); }
      catch { throw Error(name+': malformed or truncated JSON.'); }
      if (item?.format !== format || item.complete !== true) throw Error(name+': missing synthetic format or completion marker.');
      return item;
    }
    const result = json('result.json','ifs-synthetic-result-v1');
    if (!Array.isArray(result.warnings) || !result.warnings.every(w=>typeof w==='string' && w.trim())) throw Error('result.json: malformed warning list.');
    warnings = result.warnings.slice();
    const gcode = text('plate_1.gcode');
    const match = /^; IFS-SYNTHETIC-GCODE-V1\n; model=([a-f0-9]{64})\n; settings=([a-f0-9]{64})\nG90\n; IFS-END\n?$/.exec(gcode);
    if (!match) throw Error('plate_1.gcode: malformed or truncated synthetic fixture.');
    const {settings} = json('effective-settings.json','ifs-synthetic-settings-v1');
    const files = Object.create(null);
    for (const name of [...MODELS[model],...sliceNames]) {
      const data = raw?.[name];
      if (!(data instanceof Uint8Array) || !data.byteLength) throw Error(name+': missing or empty.');
      if (data.byteLength > 1024*1024) throw Error(name+': exceeds synthetic fixture size limit.');
      files[name] = {bytes:data.byteLength,sha256:hash(data)};
    }
    if (!HEX.test(result.gcodeSha256) || match[1] !== result.modelSha256 || match[2] !== result.settingsSha256)
      throw Error('result.json and plate_1.gcode: missing or mismatched provenance.');
    const receipt = {model,files,settings,expected,slice:{modelSha256:result.modelSha256,settingsSha256:result.settingsSha256,
      gcodeSha256:result.gcodeSha256,resultSha256:files['result.json'].sha256,warnings}};
    if (model==='sniper-priest') {
      const audit = json('final_3mf_audit_summary.json','ifs-synthetic-audit-v1');
      const table = json('contact-table.json','ifs-synthetic-contacts-v1');
      receipt.audit = {...audit,contacts:table.contacts,receiptSha256:files['final_3mf_audit_summary.json'].sha256};
    }
    return {receipt,...validateMiniatureEvidence(receipt)};
  } catch (error) {
    return {complete:false,issues:[error.message],warnings,printApproved:false};
  }
}
