// Explicitly selected catalog metadata only. Never loads meshes, URLs or Drive.
export type SourceCatalogMatch = {
  sourceId:string
  creator?:string
  sourceUrl?:string
  catalog:{title?:string;category?:string;tags:string[];collections:string[]}
}
export type SourceCatalogRow = Readonly<SourceCatalogMatch & {
  hash:string
  byteLength:number
  filename?:string
}>
export type SourceCatalog = {
  accepted:number
  skipped:number
  conflicts:number
  rows:readonly SourceCatalogRow[]
  lookup(hash:string,byteLength:number):SourceCatalogMatch|undefined
}

function* records(input:string):Generator<string[]> {
  let row:string[]=[], field='', quoted=false, closed=false
  for(let i=0;i<input.length;i++){
    const ch=input[i]
    if(quoted){
      if(ch!=='"')field+=ch
      else if(input[i+1]==='"'){field+='"';i++}
      else{quoted=false;closed=true}
    }else if(ch===',' || ch==='\n' || ch==='\r'){
      row.push(field);field='';closed=false
      if(ch!==','){
        if(ch==='\r' && input[i+1]==='\n')i++
        yield row;row=[]
      }
    }else if(ch==='"' && !field && !closed)quoted=true
    else if(ch==='"'||closed)throw Error('Invalid CSV quoting.')
    else field+=ch
    if(field.length>32_768||row.length>64)throw Error('The catalog contains an oversized CSV record.')
  }
  if(quoted)throw Error('The catalog has an unterminated CSV value.')
  if(row.length||field||closed)yield [...row,field]
}

export const SOURCE_CATALOG_MAX_CHARS=4*1024*1024
export function parseSourceCatalog(csv:string):SourceCatalog {
  if(csv.length>SOURCE_CATALOG_MAX_CHARS)throw Error('The metadata catalog is too large.')
  const rows=records(csv.replace(/^\ufeff/,''))
  const header=rows.next().value
  const names=['asset_id','sha256','size_bytes','source_format','original_model_name',
    'creator','category','source_url','design_family','filename']
  if(!header||names.some(name=>header.filter((col:string)=>col.trim().toLowerCase()===name).length!==1))
    throw Error('Select a Battlefield Foundry catalog CSV with asset IDs, SHA-256 and sizes.')
  const col=new Map<string,number>(header.map((name:string,i:number)=>[name.trim().toLowerCase(),i]))
  const byHash=new Map<string,{length:number;match:SourceCatalogMatch;filename?:string}>()
  const byId=new Map<string,string>(), blocked=new Set<string>(), blockedIds=new Set<string>()
  let seen=0,skipped=0
  for(const row of rows) {
    if(++seen>10_000)throw Error('The catalog exceeds 10,000 entries.')
    if(row.every(v=>!v.trim()))continue
    const get=(name:string)=>row[col.get(name)!]?.trim()??''
    const hash=get('sha256').toLowerCase(), id=get('asset_id'), size=get('size_bytes'), length=Number(size)
    if(row.length!==header.length || !/^[0-9a-f]{64}$/.test(hash) || !id || id.length>200 ||
      /[\u0000-\u001f\u007f]/.test(id) || get('source_format').toLowerCase()!=='stl' ||
      !/^[1-9]\d*$/.test(size) || !Number.isSafeInteger(length)) { skipped++;continue }
    const text=(name:string)=>get(name).replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,240)||undefined
    let sourceUrl:string|undefined
    const rawUrl=get('source_url')
    if(rawUrl && rawUrl.length<=2048)try{
      const url=new URL(rawUrl)
      if(['https:','http:'].includes(url.protocol)&&!url.username&&!url.password) sourceUrl=url.href
    }catch{/* Invalid links are never followed. */}
    const family=text('design_family')
    const match={sourceId:id,creator:text('creator'),sourceUrl,catalog:{
      title:text('original_model_name'),category:text('category'),tags:[],collections:family?[family]:[]}}
    const priorHash=byId.get(id)
    if(priorHash&&priorHash!==hash){blocked.add(priorHash);blocked.add(hash);blockedIds.add(id)}
    if(blockedIds.has(id))blocked.add(hash)
    byId.set(id,hash)
    const prior=byHash.get(hash)
    if(prior&&(prior.length!==length||JSON.stringify(prior.match)!==JSON.stringify(match))) blocked.add(hash)
    byHash.set(hash,{length,match,filename:text('filename')?.split(/[\\/]/).at(-1)})
  }
  for(const hash of blocked)byHash.delete(hash)
  const catalogRows = Array.from(byHash,([hash,entry])=>Object.freeze({
    ...structuredClone(entry.match), hash, byteLength:entry.length, filename:entry.filename}))
  return {accepted:byHash.size,skipped,conflicts:blocked.size,rows:Object.freeze(catalogRows),lookup(hash,length){
    const entry=byHash.get(hash)
    return entry?.length===length?structuredClone(entry.match):undefined
  }}
}
