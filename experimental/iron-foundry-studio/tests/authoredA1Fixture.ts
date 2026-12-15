/** Synthetic exporter control, not a converted miniature or provider proof.
 * An off-origin, grounded stand with an elevated cap. Unequal X/Y extents
 * make a shifted, mirrored, independently centred, or discarded part visible.
 */
import { writeFileSync } from 'node:fs';
import { buildAuthoredA1Project } from '../resin3mf';

function block(x: number, y: number, z: number, w: number, d: number, h: number) {
  const points = [z, z+h].flatMap(plane => [[x,y], [x+w,y], [x+w,y+d], [x,y+d]]
    .map(([u,v]) => [u,v,plane]));
  const faces = [[0,3,2,1], [4,5,6,7], [0,1,5,4], [1,2,6,5], [2,3,7,6], [3,0,4,7]]
    .flatMap(([a,b,c,d]) => [[a,b,c],[a,c,d]]);
  const bytes = new Uint8Array(84 + 50 * faces.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(80, faces.length, true);
  faces.forEach((f, i) => f.flatMap(n => points[n]).forEach((p,k) =>
    view.setFloat32(96 + 50*i + 4*k, p, true)));
  return bytes;
}
if (!process.argv[2]) throw Error('Pass a new output 3MF path.');
const cap = block(10,-10,8,10,2.75,4);
const foot = block(9,-10,0,11,3,8);
const project = buildAuthoredA1Project(cap, foot, 'Authored test control');
writeFileSync(process.argv[2], new Uint8Array(await project.arrayBuffer()), { flag: 'wx' });
