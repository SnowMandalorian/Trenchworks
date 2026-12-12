// Node 22.12+ with --experimental-strip-types. No application changes.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [repo,stl]=process.argv.slice(2);
const {verifyStl}=await import(pathToFileURL(resolve(repo,'src/geometry/binaryStl.ts')).href);
const b=readFileSync(stl);
console.log(JSON.stringify({triangles:verifyStl(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)),pass:true}));
