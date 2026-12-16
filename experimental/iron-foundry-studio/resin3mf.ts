import { strToU8, zipSync } from 'fflate';
import { A1_PROFILE } from './resinA1Profile';
import { A1_02_PROFILE } from './resinA1Profile02';

export const BAMBU_A1_SUPPORT_SUMMARY = 'Bambu Lab A1, 0.4 mm nozzle, Generic PLA, Textured PEI, 0.20 mm layers, automatic organic tree supports';
export const BAMBU_A1_02_AUTHORED_SUMMARY = 'Bambu Lab A1, 0.2 mm nozzle, Generic PLA, Textured PEI, 0.06mm High Quality (0.06 mm layers, 0.10 mm first layer), authored supports';
const NUMBER_OF_TRIANGLES_LIMIT = 1_000_000;
const AUTHORED_02_TRIANGLES_LIMIT = 2_000_000;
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

function mesh(stl: ArrayBuffer | Uint8Array, aligned = false, maxFacets = NUMBER_OF_TRIANGLES_LIMIT) {
  const view = stl instanceof Uint8Array
    ? new DataView(stl.buffer, stl.byteOffset, stl.byteLength)
    : new DataView(stl);
  if (view.byteLength < HEADER) throw new Error('Need a validated binary STL.');
  const facets = view.getUint32(80, true);
  if (!facets || view.byteLength !== HEADER + facets * RECORD)
    throw new Error('Binary STL has an invalid record count.');
  if (facets > maxFacets)
    throw new Error('A1 project export is limited to ' + maxFacets.toLocaleString() + ' triangles. Export the FDM body STL instead.');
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
  if (!aligned && loZ !== 0) throw new Error('Ground the FDM body at exactly Z = 0 before A1 project export.');
  if (!aligned && Math.max(hiX - loX, hiY - loY, hiZ) > A1)
    throw new Error('FDM body exceeds the 256 mm A1 build envelope. Export STL and fit your actual plate.');
  const dx = A1 / 2 - (loX + hiX) / 2;
  const dy = A1 / 2 - (loY + hiY) / 2;
  return { facets, vertices: vertices.join(''), faces: faces.join(''), dx, dy, loX, loY, loZ, hiX, hiY, hiZ };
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

type AuthoredStl = ArrayBuffer | Uint8Array;
const identityPart = '1 0 0 0 1 0 0 0 1 0 0 0';
const matrixPart = '1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1';
const directTypes = XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>' +
  '<Default Extension="config" ContentType="application/octet-stream"/></Types>';
const directRels = XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Target="/' + MODEL_PATH + '" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>';

function _buildAuthoredProject(
  sculpt: AuthoredStl,
  supports: AuthoredStl,
  name: string,
  process: Record<string, unknown>,
  appMetadata: string,
  maxFacets: number,
): Blob {
  const minis = mesh(sculpt, true, maxFacets), scaffolding = mesh(supports, true, maxFacets);
  const loft = Math.min(minis.loZ, scaffolding.loZ), top = Math.max(minis.hiZ, scaffolding.hiZ);
  const lx = Math.min(minis.loX, scaffolding.loX), hx = Math.max(minis.hiX, scaffolding.hiX);
  const ly = Math.min(minis.loY, scaffolding.loY), hy = Math.max(minis.hiY, scaffolding.hiY);
  if (minis.facets + scaffolding.facets > maxFacets)
    throw new Error('The sculpt and supports together exceed the A1 project facet budget.');
  if (loft < -0.20001 || loft > 0.00001)
    throw new Error('Source supports are not grounded. Seat the full assembly together before conversion.');
  if (Math.max(hx - lx, hy - ly, top - loft) > A1)
    throw new Error('The complete aligned sculpt and supports do not fit the A1 build volume.');
  const tx = (A1 - lx - hx) / 2, ty = (A1 - ly - hy) / 2, tz = -loft;
  const piece = (id:number, m:ReturnType<typeof mesh>) => '<object id="' + id + '" type="model"><mesh><vertices>' +
    m.vertices + '</vertices><triangles>' + m.faces + '</triangles></mesh></object>';
  const model = XML + '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021">' +
    '<metadata name="Application">' + appMetadata + '</metadata><metadata name="BambuStudio:3mfVersion">1</metadata>' +
    '<resources>' + piece(1,minis) + piece(2,scaffolding) + '<object id="3" type="model"><components>' +
    '<component objectid="1" transform="' + identityPart + '"/><component objectid="2" transform="' + identityPart + '"/>' +
    '</components></object></resources><build><item objectid="3" transform="1 0 0 0 1 0 0 0 1 ' + tx + ' ' + ty + ' ' + tz + '" printable="1"/></build></model>';
  const part = (id:number,label:string,facets:number,overrides='') => '<part id="' + id + '" subtype="normal_part"><metadata key="name" value="' +
    label + '"/><metadata key="matrix" value="' + matrixPart + '"/>' + overrides + '<mesh_stat face_count="' + facets +
    '" edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/></part>';
  const title = escapeAttr(name.slice(0,100)) || 'Pre-supported miniature';
  const localSupport = '<metadata key="wall_loops" value="2"/><metadata key="outer_wall_speed" value="50"/><metadata key="inner_wall_speed" value="50"/>';
  const settings = XML + '<config><object id="3"><metadata key="name" value="' + title + '"/><metadata key="extruder" value="1"/>' +
    '<metadata face_count="' + (minis.facets + scaffolding.facets) + '"/>' + part(1,'Miniature',minis.facets) +
    part(2,'Authored supports',scaffolding.facets,localSupport) + '</object><plate><metadata key="plater_id" value="1"/>' +
    '<metadata key="plater_name" value=""/><metadata key="locked" value="false"/><model_instance><metadata key="object_id" value="3"/>' +
    '<metadata key="instance_id" value="0"/><metadata key="identify_id" value="1"/></model_instance></plate><assemble/></config>';
  const archive = zipSync({'[Content_Types].xml':file(directTypes),'_rels/.rels':file(directRels),[MODEL_PATH]:file(model),
    'Metadata/model_settings.config':file(settings),'Metadata/project_settings.config':file(JSON.stringify(process))}, {level:3,mtime:ZIP_EPOCH});
  return new Blob([new Uint8Array(archive)], { type: 'model/3mf' });
}

/** One compound print item (0.4 mm / 0.12 mm control); artwork and authored supports remain separately editable parts. */
export function buildAuthoredA1Project(sculpt: AuthoredStl, supports: AuthoredStl, name = 'Pre-supported miniature'): Blob {
  const process = {...A1_PROFILE, enable_support:'0', layer_height:'0.12', independent_support_layer_height:'0'};
  return _buildAuthoredProject(sculpt, supports, name, process, 'BambuStudio-02.09.02.65', NUMBER_OF_TRIANGLES_LIMIT);
}

/** One compound print item for Bambu Lab A1 0.2 mm nozzle (0.06mm High Quality); miniature and supports remain distinct aligned parts. */
export function buildAuthoredA1_02Project(sculpt: AuthoredStl, supports: AuthoredStl, name = 'Pre-supported miniature'): Blob {
  const process = {...A1_02_PROFILE, enable_support:'0', independent_support_layer_height:'0'};
  return _buildAuthoredProject(sculpt, supports, name, process, 'BambuStudio-02.09.01.70', AUTHORED_02_TRIANGLES_LIMIT);
}

/** Original-frame aligned bytes; the app applies no separate translation. */
export function buildAuthoredStlPair(sculpt: AuthoredStl, supports: AuthoredStl): Blob {
  const asBytes = (x:AuthoredStl) => x instanceof Uint8Array ? x : new Uint8Array(x);
  const archive = zipSync({'miniature.stl':asBytes(sculpt),'authored-supports.stl':asBytes(supports),
    'READ ME.txt':file('Import both parts together in their original alignment. Do not auto-arrange the two STLs separately.\n')},
    {level:3,mtime:ZIP_EPOCH});
  return new Blob([new Uint8Array(archive)], {type:'application/zip'});
}
