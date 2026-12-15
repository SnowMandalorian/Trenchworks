import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { buildBambuA1Project } from '../resin3mf';

/** Closed 32 x 14 x 24 mm control: two 12 mm cantilevered shelves at Z=18. */
export function overhangFixture(dx = 0, dy = 0, dz = 0): Uint8Array {
  const section = [[-16,24],[16,24],[16,18],[4,18],[4,0],[-4,0],[-4,18],[-16,18]];
  const points = [-7,7].flatMap(y => section.map(([x,z]) => [x+dx,y+dy,z+dz]));
  const tris: number[][] = [];
  for (const [a,b,c] of [[0,1,2],[0,2,7],[3,4,5],[3,5,6],[3,6,7],[3,7,2]])
    tris.push([a,b,c],[a+8,c+8,b+8]);
  for (let a = 0; a < 8; a++) {
    const b = (a + 1) % 8;
    tris.push([a,b+8,b],[a,a+8,b+8]);
  }
  const data = new Uint8Array(84 + 50 * tris.length);
  const v = new DataView(data.buffer);
  v.setUint32(80, tris.length, true);
  tris.forEach(([a,b,c], i) => {
    [a,c,b].flatMap(j => points[j]).forEach((value, j) => v.setFloat32(96 + 50*i + 4*j, value, true));
  });
  return data;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const stl = overhangFixture();
  if (!process.argv[2] || !process.argv[3]) throw new Error('Pass output STL and project 3MF paths');
  writeFileSync(process.argv[2], stl, { flag: 'wx' });
  const blob = buildBambuA1Project(stl, 'FDM body & supports');
  writeFileSync(process.argv[3], new Uint8Array(await blob.arrayBuffer()), { flag: 'wx' });
}
