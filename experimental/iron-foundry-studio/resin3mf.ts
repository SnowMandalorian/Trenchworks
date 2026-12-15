import { strToU8, zipSync } from 'fflate';
import { A1_PROFILE } from './resinA1Profile';

export const BAMBU_A1_SUPPORT_SUMMARY = 'Bambu Lab A1, 0.4 mm nozzle, Generic PLA, Textured PEI, 0.20 mm layers, automatic organic tree supports';
const NUMBER_OF_TRIANGLES_LIMIT = 1_000_000;
const A1 = 256;
const HEADER = 84;
const RECORD = 50;
const MODEL_PATH = '3D/3dmodel.model';
// DOS ZIP timestamps cannot precede 1980. Fixed local time writes identical DOS fields.
const ZIP_EPOCH = new Date(2000, 0, 1);
const XML = '<?xml version="1.0" encoding="UTF-8"?>\n';
const escapeAttr = (raw: string) => raw.replace(/[^\x20-\x7e]/g, '_').replace(/[&<>"']/g, ch =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[ch]!);
const file = (s: string) => strToU8(s);

function mesh(stl: ArrayBuffer | Uint8Array) {
  const view = stl instanceof Uint8Array
    ? new DataView(stl.buffer, stl.byteOffset, stl.byteLength)
    : new DataView(stl);
  if (view.byteLength < HEADER) throw new Error('Need a validated binary STL.');
  const facets = view.getUint32(80, true);
  if (!facets || view.byteLength !== HEADER + facets * RECORD)
    throw new Error('Binary STL has an invalid record count.');
  if (facets > NUMBER_OF_TRIANGLES_LIMIT)
    throw new Error('A1 project export is limited to 1 million triangles. Export the FDM body STL instead.');
  const ids = new Map<string, number>();
  const vertices: string[] = [];
  const faces: string[] = [];
  let loX = Infinity, loY = Infinity, loZ = Infinity;
  let hiX = -Infinity, hiY = -Infinity, hiZ = -Infinity;
  const id = (p: number) => {
    const x = view.getFloat32(p, true);
    const y = view.getFloat32(p + 4, true);
    const z = view.getFloat32(p + 8, true);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z))
      throw new Error('FDM body contains a non-finite coordinate.');
    const key = x + ',' + y + ',' + z; // Float32 -> shortest decimal round-trips (normalizes -0).
    let value = ids.get(key);
    if (value === undefined) {
      value = vertices.length;
      ids.set(key, value);
      vertices.push('<vertex x="' + x + '" y="' + y + '" z="' + z + '"/>');
      loX = Math.min(loX, x); hiX = Math.max(hiX, x);
      loY = Math.min(loY, y); hiY = Math.max(hiY, y);
      loZ = Math.min(loZ, z); hiZ = Math.max(hiZ, z);
    }
    return value;
  };
  for (let i = 0; i < facets; i++) {
    const p = HEADER + i * RECORD + 12;
    const a = id(p), b = id(p + 12), c = id(p + 24);
    if (a === b || b === c || a === c) throw new Error('FDM body contains a collapsed triangle.');
    faces.push('<triangle v1="' + a + '" v2="' + b + '" v3="' + c + '"/>');
  }
  if (loZ !== 0) throw new Error('Ground the FDM body at exactly Z = 0 before A1 project export.');
  if (Math.max(hiX - loX, hiY - loY, hiZ) > A1)
    throw new Error('FDM body exceeds the 256 mm A1 build envelope. Export STL and fit your actual plate.');
  const dx = A1 / 2 - (loX + hiX) / 2;
  const dy = A1 / 2 - (loY + hiY) / 2;
  return { facets, vertices: vertices.join(''), faces: faces.join(''), dx, dy };
}

/**
 * One unsliced project. Caller must supply an already topology-validated FDM
 * body in millimeters at world Z0. This preserves all facet coordinates and
 * orientation, translates the instance in XY to plate center and asks Bambu
 * Studio to generate its own supports when sliced. Never embeds old supports,
 * pre-sliced G-code, monitor state, credentials, account or printer serial.
 */
export function buildBambuA1Project(stl: ArrayBuffer | Uint8Array, name = 'FDM body'): Blob {
  const m = mesh(stl);
  const title = escapeAttr(name.slice(0, 100)) || 'FDM body';
  const types = XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>' +
    '<Default Extension="config" ContentType="application/octet-stream"/></Types>';
  const rels = XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Target="/' + MODEL_PATH + '" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>';
  const model = XML + '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021">' +
    // BambuStudio detects its project metadata by the Application prefix, not
    // just the namespace. This identifies the target dialect, not the author.
    '<metadata name="Application">BambuStudio-02.09.02.65</metadata>' +
    '<metadata name="BambuStudio:3mfVersion">1</metadata>' +
    '<metadata name="Description">Unsliced FDM body prepared in Iron Foundry Studio.</metadata>' +
    '<resources><object id="1" type="model"><mesh><vertices>' +
    m.vertices + '</vertices><triangles>' + m.faces + '</triangles></mesh></object></resources>' +
    '<build><item objectid="1" transform="1 0 0 0 1 0 0 0 1 ' + m.dx + ' ' + m.dy + ' 0" printable="1"/></build></model>';
  const settings = XML + '<config><object id="1"><metadata key="name" value="' + title +
    '"/><metadata key="extruder" value="1"/><metadata face_count="' + m.facets +
    '"/><part id="1" subtype="normal_part"><metadata key="name" value="' + title +
    '"/><metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>' +
    '<mesh_stat face_count="' + m.facets + '" edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/></part></object>' +
    '<plate><metadata key="plater_id" value="1"/><metadata key="plater_name" value=""/><metadata key="locked" value="false"/>' +
    '<model_instance><metadata key="object_id" value="1"/><metadata key="instance_id" value="0"/>' +
    '<metadata key="identify_id" value="1"/></model_instance></plate><assemble/></config>';
  const archive = zipSync({
    '[Content_Types].xml': file(types),
    '_rels/.rels': file(rels),
    [MODEL_PATH]: file(model),
    'Metadata/model_settings.config': file(settings),
    'Metadata/project_settings.config': file(JSON.stringify(A1_PROFILE))
  }, { level: 3, mtime: ZIP_EPOCH });
  return new Blob([new Uint8Array(archive)], { type: 'model/3mf' });
}
