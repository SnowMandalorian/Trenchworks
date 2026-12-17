import { catalogParts, type CatalogPart } from './catalog'

type Root = File | FileSystemEntry
type Item = { path:string; open:()=>Promise<File> }
export type ImportInput = { file:File; sourcePath:string; part?:CatalogPart }
type OnIssue = (path:string, error:unknown)=>void

// The drag store becomes protected when dispatch ends. Take handles now, not
// after an await. A synthetic drop or a picker may only supply File objects.
export function captureDrop(data:DataTransfer):Root[] {
  const roots:Root[]=[]
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind!=='file') continue
    const root=item.webkitGetAsEntry?.() ?? item.getAsFile()
    if(root) roots.push(root)
  }
  return roots.length ? roots : Array.from(data.files)
}

function localPath(file:File, fallback:string){
  const bridge = (globalThis as {ifsLocalFile?:{pathFor:(f:File)=>string}}).ifsLocalFile
  return bridge?.pathFor(file) || file.webkitRelativePath || fallback
}

// Read only the tree the OS granted. Never accept paths from the renderer
// for privileged disk reads. One directory page and one model job at a time.
export async function importBatch(
  roots:Root[], signal:AbortSignal, scan:(count:number)=>void,
  issue:OnIssue, consume:(input:ImportInput,index:number,total:number)=>Promise<void>,
){
  const items:Item[]=[]
  let visited=0
  const visit=async(root:Root,path:string,depth:number):Promise<void>=>{
    signal.throwIfAborted()
    if(++visited>100_000) throw Error('More than 100,000 entries. Drop smaller subfolders instead.')
    if(visited%128===0){
      scan(items.length)
      await new Promise(resolve=>setTimeout(resolve,0))
      signal.throwIfAborted()
    }
    if('isDirectory' in root && root.isDirectory){
      if(depth>=64){issue(path,Error('Folder nesting exceeds 64 levels. Drop this subfolder directly.'));return}
      const reader=(root as FileSystemDirectoryEntry).createReader()
      for(;;){
        signal.throwIfAborted()
        let page:FileSystemEntry[]
        try {page=await new Promise<FileSystemEntry[]>((ok,fail)=>reader.readEntries(ok,fail))}
        catch(e){issue(path,e);return}
        if(!page.length) return
        for(const child of page) await visit(child,path+'/'+child.name,depth+1)
      }
    }
    if(!/\.stl$/i.test(root.name) && !(depth===0&&/\.iron\.bin$/i.test(root.name))){
      if(!depth) issue(path,Error('Choose an STL, folder or .iron.bin collection.'))
      return
    }
    items.push({path,open:()=> 'isFile' in root ?
      new Promise<File>((ok,fail)=>(root as FileSystemFileEntry).file(ok,fail)) : Promise.resolve(root)})
  }
  scan(0)
  for(const root of roots) await visit(root,root.name,0)
  for(const [i,item] of items.entries()){
    signal.throwIfAborted()
    try{
      const file=await item.open()
      signal.throwIfAborted()
      const sourcePath=localPath(file,item.path)
      if(!/\.iron\.bin$/i.test(file.name)){
        await consume({file,sourcePath},i,items.length)
      }else{
        const parts=await catalogParts(file)
        for(const [j,part] of parts.entries()){
          signal.throwIfAborted()
          try{await consume({file:part.file,sourcePath,part},i*parts.length+j,items.length*parts.length)}
          catch(e){signal.throwIfAborted();issue(part.file.name,e)}
        }
      }
    }catch(e){signal.throwIfAborted();issue(item.path,e)}
  }
  signal.throwIfAborted()
  return items.length
}

export function bindImports(input:HTMLInputElement, library:HTMLElement, table:HTMLElement,
  run:(roots:Root[],drop?:DragEvent)=>Promise<void>){
  input.onchange=()=>{
    const files=Array.from(input.files ?? [])
    input.value=''
    if(files.length) void run(files)
  }
  const clear=()=>{library.removeAttribute('data-import');table.removeAttribute('data-import')}
  function drag(e:DragEvent){
    if(!e.dataTransfer?.types.includes('Files'))return
    e.preventDefault()
    const target=e.target instanceof Node?e.target:null
    const place=table.contains(target)
    const accept=place||library.contains(target)
    e.dataTransfer.dropEffect=accept?'copy':'none'
    if(e.type==='drop'){
      clear()
      if(accept) void run(captureDrop(e.dataTransfer),place?e:undefined)
    }else{
      table.dataset.import=place?'active':'ready'
      library.dataset.import=library.contains(target)?'active':'ready'
    }
  }
  document.addEventListener('dragover',drag,true)
  document.addEventListener('drop',drag,true)
  document.addEventListener('dragleave',e=>{if(!e.relatedTarget)clear()},true)
  window.addEventListener('blur',clear)
  document.addEventListener('dragend',clear)
}
