// Read the existing Iron Foundry collection container. Do not import its scene,
// materializations or thumbnails, and never resolve source links from the file.
import type { AssetData } from './assets'
export type CatalogPart = {file: File} & Pick<AssetData, 'hash'|'creator'|'sourceUrl'|'catalog'>
const label = (value: unknown, limit = 200) =>
  typeof value === 'string' ? value.trim().slice(0, limit) || undefined : undefined
function labels(values: unknown): string[] {
  if (!Array.isArray(values)) return []
  return [...new Set(values.slice(0, 48).flatMap(v => label(v, 80) ?? []))]
}
export async function catalogParts(archive:File):Promise<CatalogPart[]>{
 if(archive.size<5)throw Error('The collection file is incomplete.');
 const n=new DataView(await archive.slice(0,4).arrayBuffer()).getUint32(0,true);
 if(!n||n>8*1024**2||n+4>archive.size)throw Error('The collection header is invalid.');
 let parsed:unknown;
 try{parsed=JSON.parse(await archive.slice(4,4+n).text());}catch{throw Error('Cannot read this collection header.');}
 const {format,rows}=parsed as {format?:unknown;rows?:unknown}??{};
 if(format!=='iron-foundry/1'||!Array.isArray(rows)||rows.length>5000)throw Error('Not an Iron Foundry collection.');
 let off=4+n;const entries:CatalogPart[]=[];
 for(const e of rows){
   if(!e||!Number.isSafeInteger(e.size)||e.size<=0||off+e.size>archive.size||
      typeof e.file!=='string'||typeof e.hash!=='string'||!/^[a-f0-9]{64}$/.test(e.hash))throw Error('The collection contains an invalid model record.');
   const name=e.file.split(/[\\/]/).at(-1).slice(0,240);
   if(name.toLowerCase().endsWith('.stl')){
     const creator = label(e.creator)
     const catalog = {title: label(e.title), category: label(e.category, 100),
       tags: labels(e.tags), collections: labels(e.collections)}
     let sourceUrl:string|undefined;
     if(typeof e.sourceUrl==='string'&&e.sourceUrl.length<=2048){try{const u=new URL(e.sourceUrl);if(['https:','http:'].includes(u.protocol)&&!u.username&&!u.password)sourceUrl=u.href;}catch{/* leave unknown */}}
     entries.push({file:new File([archive.slice(off,off+e.size)],name,{type:'model/stl'}),hash:e.hash,creator,sourceUrl,catalog});
   }
   off+=e.size;
 }
 if(off!==archive.size)throw Error('The collection has unexpected trailing bytes.');
 if(!entries.length)throw Error('This collection contains no STL files.');
 return entries;
}
