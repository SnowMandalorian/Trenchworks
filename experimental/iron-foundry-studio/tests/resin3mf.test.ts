import assert from 'node:assert/strict';
import test from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { buildBambuA1Project } from '../resin3mf';
import { overhangFixture } from './resinA1Fixture';

test('A1 project includes only unsliced mesh and stock A1 settings with organic supports', async () => {
  const body = overhangFixture(20, -8);
  const before = body.slice();
  const blob = buildBambuA1Project(body, '<Terrain "body" & shelf>');
  assert.equal(blob.type, 'model/3mf');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  assert.deepEqual(bytes, new Uint8Array(await buildBambuA1Project(body, '<Terrain "body" & shelf>').arrayBuffer()));
  assert.deepEqual(body, before);
  const entries = unzipSync(bytes);
  assert.deepEqual(Object.keys(entries).sort(), [
    '3D/3dmodel.model', 'Metadata/model_settings.config', 'Metadata/project_settings.config',
    '[Content_Types].xml', '_rels/.rels'
  ]);
  const xml = strFromU8(entries['3D/3dmodel.model']);
  assert.match(xml, /unit="millimeter"/);
  assert.match(xml, /transform="1 0 0 0 1 0 0 0 1 108 136 0"/);
  assert.match(xml, /x="4" y="-15" z="24"/);
  assert.equal(xml.match(/<triangle /g)?.length, 28);
  assert.match(strFromU8(entries['Metadata/model_settings.config']), /&lt;Terrain &quot;body&quot; &amp; shelf&gt;/);
  const c = JSON.parse(strFromU8(entries['Metadata/project_settings.config']));
  assert.equal(c.printer_settings_id, 'Bambu Lab A1 0.4 nozzle');
  assert.equal(c.curr_bed_type, 'Textured PEI Plate');
  assert.deepEqual(c.filament_settings_id, ['Generic PLA @BBL A1']);
  assert.equal(c.enable_support, '1');
  assert.equal(c.support_type, 'tree(auto)');
  assert.equal(c.support_style, 'tree_organic');
  assert.equal(c.support_on_build_plate_only, '1');
});
test('malformed, oversized and off-bed inputs are rejected, including byte slices', () => {
  const original = overhangFixture();
  assert.throws(() => buildBambuA1Project(original.subarray(1)), /binary STL|record count/);
  assert.throws(() => buildBambuA1Project(overhangFixture(0,0,1)), /Z = 0/);
  const tooLarge = overhangFixture();
  new DataView(tooLarge.buffer).setFloat32(96, 257, true);
  assert.throws(() => buildBambuA1Project(tooLarge), /exceeds the 256 mm/);
  const notAFace = overhangFixture();
  notAFace.copyWithin(96, 108, 120);
  assert.throws(() => buildBambuA1Project(notAFace), /collapsed triangle/);
});

test('Authored A1 has two aligned editable parts and no regenerated supports', async () => {
  const {buildAuthoredA1Project,buildAuthoredStlPair}=await import('../resin3mf');
  const sculpture=overhangFixture(0,0,5), supports=overhangFixture(0,2,-0.075);
  const entries=unzipSync(new Uint8Array(await buildAuthoredA1Project(sculpture,supports).arrayBuffer()));
  const model=strFromU8(entries['3D/3dmodel.model']), config=strFromU8(entries['Metadata/model_settings.config']);
  assert.equal(model.match(/<build><item objectid="3"/g)?.length,1);
  assert.match(model,/<component objectid="1"[^/]+\/><component objectid="2"/);
  assert.match(model,/0\.07500000298023224" printable="1"/);
  assert.match(config,/<part id="1"[^>]*>[^]*?value="Miniature"/);
  assert.match(config,/<part id="2"[^>]*>[^]*?value="Authored supports"[^]*?key="outer_wall_speed" value="50"/);
  const process=JSON.parse(strFromU8(entries['Metadata/project_settings.config']));
  assert.equal(process.enable_support,'0');assert.equal(process.layer_height,'0.12');
  const pair=unzipSync(new Uint8Array(await buildAuthoredStlPair(sculpture,supports).arrayBuffer()));
  assert.deepEqual(pair['miniature.stl'],sculpture);assert.deepEqual(pair['authored-supports.stl'],supports);
  assert.throws(()=>buildAuthoredA1Project(sculpture,overhangFixture(0,0,-1)),/not grounded/);
});

test('Authored A1 0.2 mm embeds stock 0.06mm High Quality @BBL A1 0.2 nozzle profile and keeps 0.4 mm separate', async () => {
  const {buildAuthoredA1_02Project}=await import('../resin3mf');
  const sculpture=overhangFixture(0,0,5), supports=overhangFixture(0,2,0);
  const entries=unzipSync(new Uint8Array(await buildAuthoredA1_02Project(sculpture,supports,'Combat Engineer').arrayBuffer()));
  const model=strFromU8(entries['3D/3dmodel.model']);
  const config=strFromU8(entries['Metadata/model_settings.config']);
  assert.equal(model.match(/<build><item objectid="3"/g)?.length,1);
  assert.match(model,/<component objectid="1"[^/]+\/><component objectid="2"/);
  assert.match(config,/<part id="1"[^>]*>[^]*?value="Miniature"/);
  assert.match(config,/<part id="2"[^>]*>[^]*?value="Authored supports"/);
  const process=JSON.parse(strFromU8(entries['Metadata/project_settings.config']));
  assert.equal(process.printer_settings_id,'Bambu Lab A1 0.2 nozzle');
  assert.equal(process.print_settings_id,'0.06mm High Quality @BBL A1 0.2 nozzle');
  assert.deepEqual(process.filament_settings_id,['Generic PLA @BBL A1 0.2 nozzle']);
  assert.equal(process.layer_height,'0.06');
  assert.equal(process.initial_layer_print_height,'0.1');
  assert.equal(process.enable_support,'0');
  assert.equal(process.independent_support_layer_height,'0');
});
