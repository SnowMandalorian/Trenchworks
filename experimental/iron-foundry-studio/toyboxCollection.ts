import './toyboxCollection.css'
import {createPersistentSampleCache} from './toyboxPersistentSampleCache'
import {inspectAsset} from './assets'
import {raster,width,height} from './shelfRaster'
import {createLocalCategorizer,type InventoryCandidate} from './toyboxLocalCategorizer'
import {sourceIdentity} from './toyboxSourceIdentity'
import {element} from './shelfInspector'
import {overallMeasurement,clearOpening} from './toyboxMeasurements'
import {classifyAsset} from './toyboxIntelligence'
import {categoryChange,decodeCategoryLedger,SAVED_CATEGORY_KEY,type CategoryLedger,type SavedCategory} from './toyboxSavedCategories'
import {deriveBuildTraits,matchesBuildQuery,parseBuildQuery} from './toyboxSemantic'
import type {ShelfAsset} from './storage'
import {parseSourceCatalog,SOURCE_CATALOG_MAX_CHARS,type SourceCatalog,type SourceCatalogRow} from './toyboxSourceCatalog'

type Grant={id:string;label:string}
type Local={id:string;sourceKey?:string;name:string;relativePath:string;size:number;mtimeMs:number}
type Bridge={
  choose():Promise<Grant|null>;list():Promise<Grant[]>
  scan(id:string):Promise<{items:Local[];complete:boolean;skipped:number}>
  read(grant:string,id:string,offset:number,length:number):Promise<Uint8Array>
  forget(id:string):Promise<void>
}
type Props={
  assets:()=>ReadonlyMap<string,ShelfAsset>
  importFile:(file:File,relativePath:string,entryId?:string,sourceKey?:string)=>Promise<void>
  place:(hash:string)=>void
  loadCatalog:()=>Promise<string|undefined>
  saveCatalog:(csv:string)=>Promise<void>
  onCatalogChanged?:()=>void
  onSessionCategoriesChanged?:()=>void
}
const normalize=(s:string)=>s.normalize('NFD').toLowerCase().replace(/\p{M}/gu,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
const suggestKey=(name:string,size:number)=>name.toLowerCase()+'\n'+size
const limit=32
const nameOrder=new Intl.Collator(undefined,{sensitivity:'base',numeric:true})
type Row={title:string;search:string;bytes:number;when:number;source:string;category?:string;extent?:number;traits:ReturnType<typeof deriveBuildTraits>;hash?:string;local?:Local;grant?:Grant;csv?:SourceCatalogRow}
export function mountCollection(p:Props){
  const bridge=(window as Window & {ifsSourceFolders?:Bridge}).ifsSourceFolders
  let catalog:SourceCatalog|undefined, pending:Promise<void>|undefined, controller:AbortController|undefined
  let grants:Grant[]=[]
  const discovered=new Map<string,Local[]>()
  const unready=new Set<string>()
  let inspectLocal=false, sampling:InventoryCandidate|undefined
  const reviewLimit=12
  type Decision='confirmed'|'rejected'
  type Review={key:string;name:string;hash:string;suggestion:ReturnType<typeof classifyAsset>;decision?:Decision;previous?:Decision;canUndo?:boolean}
  let categories:CategoryLedger={overrides:[],audit:[]}, categoryStorageError=false
  function loadCategories(){
    try {categories=decodeCategoryLedger(localStorage.getItem(SAVED_CATEGORY_KEY));categoryStorageError=false}
    catch {categories={overrides:[],audit:[]};categoryStorageError=true}
  }
  loadCategories()
  function appliedFor(hash:string){return categories.overrides.find(x=>x.hash===hash)}
  function displayAssets():ReadonlyMap<string,ShelfAsset>{
    const base=p.assets()
    if(!categories.overrides.length)return base
    const view=new Map(base)
    for(const active of categories.overrides){
      const asset=base.get(active.hash)
      // A later explicit Shelf edit outranks a filename-derived suggestion.
      if(asset&&!asset.toybox?.category?.trim())
        view.set(active.hash,{...asset,toybox:{...asset.toybox,category:active.category}})
    }
    return view
  }
  function changeCategory(event:'applied'|'undone',item:SavedCategory){
    try{
      const current=decodeCategoryLedger(localStorage.getItem(SAVED_CATEGORY_KEY))
      const next=categoryChange(current,event,item)
      // The override and audit are committed together; failure changes neither.
      localStorage.setItem(SAVED_CATEGORY_KEY,JSON.stringify({version:1,...next}))
      categories=next;categoryStorageError=false
      status.textContent=event==='applied'?'Category saved on this device.':'Saved category undone. The Shelf’s current category is shown.'
    }catch{
      loadCategories()
      status.textContent='Could not '+(event==='applied'?'save':'undo')+' the category. No change was made by this action.'
    }
    renderReviewQueue();p.onSessionCategoriesChanged?.();render()
  }
  const localReviews=new Map<string,Review>()
  function clearLocalReview(){localReviews.clear();sampleOutput.replaceChildren();renderReviewQueue()}
  const categorizer=bridge&&createLocalCategorizer(bridge,{isCurrent:row=>
    inspectLocal&&sampling===row&&!unready.has(row.grant)&&
    !!discovered.get(row.grant)?.some(item=>item.id===row.id&&item.size===row.size)})
  const sampleCache=bridge&&createPersistentSampleCache()
  const recipe='shelf-shaded-v1'
  let cacheEpoch=0
  let page=0, started=false
  let catalogTask=Promise.resolve()
  const d=element('dialog','','toy-collection')
  d.setAttribute('aria-label','Discover models')
  d.onkeydown=e=>e.stopPropagation()
  const top=element('header')
  const button=(text:string,run:()=>void)=>{
    const b=element('button',text);b.onclick=run;return b
  }
  const close=button('Close',()=>d.close())
  top.append(element('h1','Discover models'),close)
  const intro=element('p','Search your Shelf, selected folders, and catalog in one place. Add folder lets Studio list STL filenames and basic file details in that folder and its subfolders. Studio opens a model from those folders only when you click Import or explicitly run a local sample.')
  const controls=element('div','','toy-collection-tools')
  const add=button('Add folder',()=>void action(async()=>{await bridge?.choose();await refresh()}))
  const update=button('Refresh folders',()=>void action(refresh))
  add.disabled=update.disabled=!bridge
  if(!bridge)add.title=update.title='Available in the Windows app.'
  const upload=element('input')
  upload.type='file';upload.accept='.csv,text/csv';upload.hidden=true
  // File parsing can finish out of order. Publish and persist in selection order.
  function enqueueCatalog(run:()=>Promise<void>){
    catalogTask=catalogTask.catch(()=>{}).then(()=>action(run))
  }
  upload.onchange=()=>{
    const f=upload.files?.[0];upload.value=''
    if(!f)return
    if(f.size>SOURCE_CATALOG_MAX_CHARS){status.textContent='Choose a catalog CSV under 4 MiB.';return}
    status.textContent='Catalog update queued…'
    enqueueCatalog(async()=>{
      const csv=await f.text(), parsed=parseSourceCatalog(csv)
      await p.saveCatalog(csv);catalog=parsed;page=0;p.onCatalogChanged?.()
      status.textContent=parsed.accepted+' catalog entries · '+(parsed.skipped+parsed.conflicts)+' skipped or conflicting'
    })
  }
  controls.append(add,update,button('Load catalog CSV',()=>upload.click()),upload)
  const localOnly=element('input')
  localOnly.type='checkbox';localOnly.disabled=!bridge
  localOnly.onchange=()=>{inspectLocal=localOnly.checked;if(!inspectLocal){controller?.abort();clearLocalReview()}render()}
  const localLabel=element('label')
  localLabel.append(localOnly,' Enable local categorizer samples for this session')
  const clearSamples=button('Clear saved local previews',()=>void action(async()=>{
    if(!sampleCache||controller)return
    cacheEpoch++;sampleOutput.replaceChildren()
    status.textContent=await sampleCache.clear()?'Saved local previews cleared.':'Could not clear saved previews. Try again.'
  }))
  const sampleOutput=element('div')
  const reviewQueue=element('section')
  reviewQueue.setAttribute('aria-label','Local suggestion review queue')
  reviewQueue.hidden=true
  const savedCategories=element('details')
  const sources=element('details')
  sources.append(element('summary','Manage folder access'))
  const folders=element('ul')
  sources.append(folders)
  const query=element('input')
  query.type='search';query.placeholder='Try “trench corner”, “intact”, or an artist';query.setAttribute('aria-label','Find models')
  const sort=element('select')
  sort.setAttribute('aria-label','Sort discovery results')
  for(const [id,label] of [['','Available first'],['name','Name'],['date','Newest known'],['size','Largest file'],['category','Category'],['footprint','Largest measured dimension']])sort.add(new Option(label,id))
  const filters=element('div','','toy-collection-tools');filters.append(query,sort)
  const status=element('output','','toy-collection-status');status.setAttribute('aria-live','polite')
  const progress=element('progress');progress.hidden=true;progress.max=1
  const cancel=button('Cancel file read',()=>controller?.abort());cancel.hidden=true
  const results=element('ul','','toy-collection-results')
  const footer=element('footer')
  d.append(top,intro,controls,localLabel,element('small','Local only. Sample previews are saved on this device until cleared or evicted. Cloud categorization is off.'),clearSamples,sources,filters,status,progress,cancel,sampleOutput,reviewQueue,savedCategories,results,footer)
  d.addEventListener('close',()=>{inspectLocal=localOnly.checked=false;clearLocalReview();render()})
  d.addEventListener('cancel',e=>{if(controller){e.preventDefault();controller.abort()}})
  document.body.append(d)
  window.addEventListener('storage',e=>{
    if(e.key!==SAVED_CATEGORY_KEY&&e.key!==null)return
    loadCategories();renderReviewQueue();p.onSessionCategoriesChanged?.();render()
  })

  function rows():Row[]{
    const existing=displayAssets(), items:Row[]=[]
    const identity=sourceIdentity(existing.values())
    const live=new Set(grants.filter(g=>!unready.has(g.id)).flatMap(g=>(discovered.get(g.id)??[]).map(r=>r.id)))
    const hints=new Map<string,SourceCatalogRow|null>()
    for(const r of catalog?.rows??[])if(r.filename){
      const k=suggestKey(r.filename,r.byteLength)
      hints.set(k,hints.has(k)?null:r)
    }
    for(const a of existing.values()){
      const match=catalog?.lookup(a.hash,a.byteLength)
      const annotated=match&&!a.catalog?{...a,catalog:match.catalog,creator:a.creator??match.creator}:a
      const c=classifyAsset(annotated), traits=deriveBuildTraits(annotated), title=annotated.catalog?.title||a.name
      const aliases=(a.toybox?.verifiedSources??[]).map(r=>r.path+
        (live.has(r.version)?' (seen in latest scan; saved copy verified)':' (saved copy verified; current source unknown)'))
      const changed=identity.changed(a)
      const stale=changed&&!!catalog?.lookup(a.hash,a.byteLength)
      const dimensions=overallMeasurement(a.bounds)
      const terms=[...traits.roles,...traits.variants].map(t=>t.id+' '+t.phrase)
      items.push({title,traits,category:c.category,extent:traits.compatibility.dimensionsMm?Math.max(...traits.compatibility.dimensionsMm):undefined,search:[title,a.name,annotated.creator,c.category,...c.tags,...terms,...aliases,a.toybox?.sourcePath].join(' '),
        source:'Shelf · '+c.category+' · '+(dimensions?'Overall footprint '+dimensions.footprint+' · '+dimensions.height+' tall':'Overall size unknown')+(annotated.creator?' · '+annotated.creator:'')+(aliases.length?' · '+aliases.join(' · '):'')+
          (changed?' · Source changed since saved — layout uses pinned copy':'')+(stale?' · Catalog matches the saved copy, not the newer imported revision.':''),

        when:a.toybox?.importedAt??0,bytes:a.byteLength,hash:a.hash})
    }
    const importedEntries=new Set([...existing.values()].flatMap(a=>a.toybox?.sourceEntryIds??[]))
    for(const grant of grants)for(const local of discovered.get(grant.id)??[]){
      if(importedEntries.has(local.id))continue
      const csv=hints.get(suggestKey(local.name,local.size))??undefined
      const traits=deriveBuildTraits({name:local.relativePath,bounds:{min:[0,0,0],max:[0,0,0]},catalog:csv?.catalog})
      items.push({title:local.name,traits,category:csv?.catalog.category,search:[local.name,local.relativePath,csv?.catalog.title,csv?.creator,csv?.catalog.category].join(' '),
        source:(unready.has(grant.id)?'Last scan · folder unavailable · ':'Local · ')+grant.label+'/'+local.relativePath+(csv?' · Possible catalog match (unverified)':'')+(csv?.catalog.category?' · Suggested category: '+csv.catalog.category:''),
        when:local.mtimeMs,bytes:local.size,local,grant,csv})
    }
    for(const csv of catalog?.rows??[]){
      const imported=existing.get(csv.hash)
      if(imported?.byteLength===csv.byteLength)continue
      const title=csv.catalog.title||csv.filename||csv.sourceId
      const traits=deriveBuildTraits({name:csv.filename??title,bounds:{min:[0,0,0],max:[0,0,0]},catalog:csv.catalog})
      items.push({title,traits,category:csv.catalog.category,search:[title,csv.filename,csv.creator,csv.catalog.category,...csv.catalog.collections].join(' '),
        source:['Catalog only',csv.creator,csv.catalog.category].filter(Boolean).join(' · '),when:0,bytes:csv.byteLength,csv})
    }
    const intent=parseBuildQuery(query.value)
    const terms=normalize(intent.text).split(' ').filter(Boolean)
    return items.filter(r=>matchesBuildQuery(r.traits,intent)&&(!terms.length||terms.every(t=>normalize(r.search).includes(t)))).sort((a,b)=>{
      const rank=(r:Row)=>r.hash?0:r.local&&r.grant&&!unready.has(r.grant.id)?1:2
      return (sort.value==='name'?nameOrder.compare(a.title,b.title):sort.value==='date'?b.when-a.when:sort.value==='size'?b.bytes-a.bytes:sort.value==='category'?nameOrder.compare(a.category??'Unclassified',b.category??'Unclassified'):sort.value==='footprint'?(b.extent??-1)-(a.extent??-1):rank(a)-rank(b)) || nameOrder.compare(a.title,b.title)
    })
  }
  function renderSavedCategories(){
    const summary=element('summary','Saved categories ('+categories.overrides.length+')')
    savedCategories.replaceChildren(summary,element('p','Saved only in this app profile. Does not change STL files or travel with exported projects.'))
    if(categoryStorageError)savedCategories.append(element('p','Saved categories could not be read.'))
    const active=element('ul')
    for(const item of categories.overrides){
      const asset=p.assets().get(item.hash)
      const row=element('li',(asset?.name??'Model not on Shelf')+' · '+item.from+' → '+item.category+
        (asset?.toybox?.category?.trim()?' (current Shelf category takes priority)':''))
      row.append(button('Undo saved category',()=>changeCategory('undone',item)))
      active.append(row)
    }
    savedCategories.append(active)
    if(categories.audit.length){
      savedCategories.append(element('h3','Recent category audit'))
      const audit=element('ul')
      for(const item of [...categories.audit].reverse()){
        const name=p.assets().get(item.hash)?.name??'Model not on Shelf'
        audit.append(element('li',name+': '+(item.event==='applied'?'Applied ':'Undid ')+item.from+' → '+item.category+' · Filename rule ('+item.rule+').'))
      }
      savedCategories.append(audit)
    }
  }
  function render(){
    if(!d.open)return
    renderSavedCategories()
    folders.replaceChildren(...grants.map(g=>{
      const li=element('li',g.label+' · '+(discovered.get(g.id)?.length??0)+' STLs '+(unready.has(g.id)?'· Last scan · folder unavailable ':''))
      const forget=button('Forget',()=>void action(async()=>{
        await bridge?.forget(g.id);discovered.delete(g.id)
        cacheEpoch++;clearLocalReview()
        const cleared=await sampleCache?.clear()
        await refresh()
        if(cleared===false)status.textContent='Folder forgotten. Saved previews could not be cleared.'
      }))
      forget.disabled=!!controller
      li.append(forget);return li
    }))
    if(!grants.length)folders.append(element('li',bridge?'No folders selected. Use Add folder to choose where Studio may look. Forget removes access without affecting files you have already imported.':'Folder discovery is available in the Windows app.'))
    const list=rows(), total=Math.max(1,Math.ceil(list.length/limit))
    page=Math.min(page,total-1)
    results.replaceChildren(...list.slice(page*limit,(page+1)*limit).map(r=>{
      const li=element('li'), info=element('div')
      info.append(element('strong',r.title),element('small',r.source+' · '+(r.bytes/1048576).toFixed(2)+' MiB'))
      if(/trench|door|entrance|portal|opening/i.test(r.search))info.append(element('small','Clear opening: '+clearOpening))
      const roles=r.traits.roles.map(role=>role.id+' ('+(role.source==='filename'?'name hint':role.source==='catalog'&&r.local&&r.csv?'unverified catalog suggestion':role.source)+')')
      if(roles.length)info.append(element('small',roles.join(' · ')))
      li.append(info)
      if(r.hash)li.append(button('Place',()=>{d.close();p.place(r.hash!)}))
      else if(r.local&&r.grant){
        const b=button('Import',()=>void importRow(r.grant!,r.local!))
        b.disabled=!!controller||unready.has(r.grant.id);
        if(unready.has(r.grant.id))b.title='Folder offline. Refresh before importing.';li.append(b)
        if(inspectLocal&&categorizer){
          const sample=button('Sample locally',()=>void sampleRow(r.grant!,r.local!,r.category))
          sample.disabled=!!controller||unready.has(r.grant.id);li.append(sample)
        }
      }else li.append(element('small','File not available here'))
      return li
    }))
    if(!list.length)results.append(element('li',query.value?'No matching models.':'Add a folder or load a catalog to find models outside your Shelf.'))
    const prev=button('Previous',()=>{page--;render()}),next=button('Next',()=>{page++;render()})
    prev.disabled=page<=0;next.disabled=page+1>=total
    add.disabled=update.disabled=!bridge||!!controller
    close.disabled=!!controller
    localOnly.disabled=!bridge||!!controller
    clearSamples.disabled=!sampleCache||!!controller
    footer.replaceChildren(prev,element('span',list.length+' results · Page '+(page+1)+' / '+total),next)
  }
  async function action(run:()=>Promise<void>){
    try{await run()}catch(e){status.textContent=e instanceof Error?e.message:'Could not update discovery.'}
    render()
  }
  function refresh(){
    if(!bridge||controller)return Promise.resolve()
    return pending??=(async()=>{
      grants=await bridge.list()
      let incomplete=0
      for(const grant of grants)try{
        const r=await bridge.scan(grant.id);discovered.set(grant.id,r.items);unready.delete(grant.id)
        if(!r.complete||r.skipped)incomplete++
      }catch{unready.add(grant.id);incomplete++}
      status.textContent=incomplete?incomplete+' folder(s) unavailable or only partially listed.':''
      render()
    })().finally(()=>{pending=undefined})
  }
  function renderReviewQueue(){
    reviewQueue.hidden=!inspectLocal||!localReviews.size
    reviewQueue.replaceChildren()
    if(reviewQueue.hidden)return
    const entries=[...localReviews.values()]
    const count=(predicate:(item:Review)=>boolean)=>entries.filter(predicate).length
    const confirmed=count(i=>i.decision==='confirmed'), rejected=count(i=>i.decision==='rejected')
    const abstained=count(i=>i.suggestion.uncertain)
    const summary=element('p',entries.length+' / '+reviewLimit+' sampled · '+confirmed+' confirmed · '+rejected+' rejected · '+abstained+' abstained · '+(entries.length-confirmed-rejected-abstained)+' pending')
    summary.setAttribute('role','status')
    const items=element('ul')
    for(const item of entries){
      const {suggestion}=item
      const review=element('li')
      review.setAttribute('aria-label','Local category suggestion')
      review.append(element('h3',item.name))
      if(suggestion.uncertain){
        review.append(element('p','No local category suggestion. '+suggestion.reason+'. Not a visual classification.'))
      }else{
        review.append(element('strong','Local suggestion: '+suggestion.category),
          element('p','Filename rule ('+suggestion.reason+'). Not a visual classification. Confirm or reject for this session only; neither changes your Shelf.'))
        const active=appliedFor(item.hash)
        const record=(decision:Decision)=>{
          if(!!appliedFor(item.hash)||item.decision===decision)return
          item.previous=item.decision
          item.canUndo=true
          item.decision=decision
          renderReviewQueue()
        }
        const undo=button('Undo review',()=>{
          if(!!appliedFor(item.hash))return
          item.decision=item.previous
          item.previous=undefined
          item.canUndo=false
          renderReviewQueue()
        })
        undo.disabled=!item.canUndo||!!active
        const confirm=button('Confirm suggestion',()=>record('confirmed')), reject=button('Reject suggestion',()=>record('rejected'))
        confirm.disabled=reject.disabled=!!active
        review.append(confirm,reject,undo)
        if(item.decision)review.append(element('p','Suggestion '+item.decision+' for this session. '+(!!active?'Category already saved for these bytes.':'Shelf unchanged.')))
        const target=p.assets().get(item.hash)
        if(target&&item.decision==='confirmed'&&!active&&!target.toybox?.category?.trim()){
          const match=catalog?.lookup(target.hash,target.byteLength)
          const observedMeta=target.toybox
          const from=classifyAsset(match&&!target.catalog?{...target,catalog:match.catalog}:target).category
          review.append(element('p','This Shelf item only: '+from+' → '+suggestion.category+'. Saved here until you undo it in Saved categories.'))
          const apply=button('Apply and save category',()=>{
            if(!inspectLocal||localReviews.get(item.key)!==item||item.decision!=='confirmed'||suggestion.uncertain||
              p.assets().get(item.hash)!==target||target.toybox!==observedMeta||appliedFor(item.hash))return
            changeCategory('applied',{hash:item.hash,from,category:suggestion.category,rule:suggestion.reason})
          })
          apply.disabled=categoryStorageError
          review.append(apply)
        }
        if(active)review.append(button('Undo applied category',()=>{
          if(!inspectLocal||appliedFor(item.hash)!==active)return
          changeCategory('undone',active)
        }))
      }
      items.append(review)
    }
    reviewQueue.append(element('h2','Session review queue'),summary,button('Clear session reviews',()=>{
      localReviews.clear();renderReviewQueue()
    }),items)
  }
  function addLocalSuggestion(name:string,hash:string,key:string){
    if(!inspectLocal)return
    if(!localReviews.has(key)&&localReviews.size>=reviewLimit)return
    const existing=localReviews.get(key)
    if(existing?.hash===hash)return
    // Filename evidence only; display pixels are never fed into this rule.
    const suggestion=classifyAsset({name,hash,triangles:0,
      bounds:{min:[0,0,0],max:[0,0,0]}})
    localReviews.set(key,{key,name,hash,suggestion})
    renderReviewQueue()
  }
  async function sampleRow(g:Grant,r:Local,category?:string,forceFresh=false){
    if(!categorizer||!inspectLocal||controller)return
    const reviewKey=JSON.stringify([g.id,r.id,r.size,r.mtimeMs])
    const c=controller=new AbortController(), row=sampling={...r,grant:g.id}
    sampleOutput.replaceChildren()
    cancel.hidden=false
    status.textContent='Preparing local sample…';render()
    try {
      await pending
      const key={grant:g.id,id:r.id,size:r.size,mtimeMs:r.mtimeMs,recipe}
      const sampleEpoch=cacheEpoch
      const currentGrants=await bridge!.list()
      if(!currentGrants.some(item=>item.id===g.id))throw Error('Folder access changed. Refresh folders.')
      const cached=forceFresh?undefined:await sampleCache?.get(key)
      c.signal.throwIfAborted()
      if(cached){
        // A stale grant or source revision may never surface persisted pixels.
        // Metadata is enough to locate a cached image, not attest source bytes.
        const currentScan=await bridge!.scan(g.id)
        if(!(await bridge!.list()).some(item=>item.id===g.id))throw Error('Folder access changed. Refresh folders.')
        if(!currentScan.items.some(item=>item.id===r.id&&item.size===r.size&&item.mtimeMs===r.mtimeMs))
          throw Error('The file changed or is unavailable. Refresh folders.')
        c.signal.throwIfAborted()
      }
      const receipt=cached??await categorizer.inspect(row,recipe,async (bytes,signal)=>{
        const asset=await inspectAsset(new File([Uint8Array.from(bytes).buffer],'sample.stl'),undefined,signal)
        // Bound the synchronous raster step independently of the STL size.
        const sample=asset.preview, count=Math.min(sample.length/9,2000)
        const preview=new Float32Array(count*9)
        for(let i=0;i<count;i++){
          const at=Math.floor(i*(sample.length/9)/count)*9
          preview.set(sample.subarray(at,at+9),i*9)
        }
        return {bytes:Uint8Array.from(raster({bounds:asset.bounds,preview})),width,height}
      },c.signal)
      c.signal.throwIfAborted()
      if(!cached&&sampleEpoch===cacheEpoch)await sampleCache?.put(key,receipt)
      c.signal.throwIfAborted()
      const canvas=element('canvas')
      canvas.width=receipt.width;canvas.height=receipt.height
      canvas.setAttribute('aria-label','Local model sample')
      canvas.getContext('2d')?.putImageData(new ImageData(Uint8ClampedArray.from(receipt.bytes),receipt.width,receipt.height),0,0)
      sampleOutput.append(element('strong',r.name),canvas,element('small',category?
        'Existing metadata suggestion: '+category+'. The thumbnail is not a visual classification.':
        'No category verified. The thumbnail is for local review.'))
      if('sha256' in receipt&&typeof receipt.sha256==='string')addLocalSuggestion(r.name,receipt.sha256,reviewKey)
      if(cached)sampleOutput.append(element('small','Cached preview: source bytes not rechecked.'),
        button('Refresh this preview',()=>void sampleRow(g,r,category,true)))
      const queueFull=!cached&&!localReviews.has(reviewKey)&&localReviews.size>=reviewLimit
      status.textContent=cached?'Cached local preview ready. No model bytes read.':
        'Local sample ready. Nothing uploaded or imported.'+(queueFull?' Review queue is full; this preview was not added.':'')
    }catch(e){status.textContent=c.signal.aborted?'Local sample cancelled.':e instanceof Error?e.message:'Could not sample this model.'}
    finally{sampling=undefined;controller=undefined;cancel.hidden=true;render()}
  }
  async function importRow(g:Grant,r:Local){
    if(!bridge||controller)return
    const c=controller=new AbortController()
    progress.hidden=cancel.hidden=false;progress.value=0
    status.textContent='Reading '+r.name+'…';render()
    try{
      await pending
      const chunks:ArrayBuffer[]=[]
      for(let i=0;i<r.size;){
        c.signal.throwIfAborted()
        const length=Math.min(1048576,r.size-i)
        const bytes=await bridge.read(g.id,r.id,i,length)
        if(bytes.length!==length)throw Error('The file changed or is incomplete. Refresh its folder.')
        chunks.push(Uint8Array.from(bytes).buffer)
        i+=bytes.length;progress.value=i/Math.max(1,r.size)
      }
      c.signal.throwIfAborted()
      cancel.hidden=true
      status.textContent='Importing '+r.name+'…'
      await p.importFile(new File(chunks,r.name,{lastModified:r.mtimeMs}),g.label+'/'+r.relativePath,r.id,r.sourceKey)
      status.textContent='Import finished. Check the Shelf for the result.'
    }catch(e){status.textContent=c.signal.aborted?'Read cancelled. No file imported.':e instanceof Error?e.message:'Could not import this file.'}
    finally{controller=undefined;progress.hidden=cancel.hidden=true;render()}
  }
  query.oninput=sort.onchange=()=>{page=0;render()}
  function init(){
    if(started)return
    started=true
    enqueueCatalog(async()=>{
      const csv=await p.loadCatalog()
      if(csv){catalog=parseSourceCatalog(csv);p.onCatalogChanged?.()}
    })
    void action(refresh)
    window.setInterval(()=>{if(!document.hidden)void action(refresh)},300_000)
  }
  function open(){
    init()
    if(!d.open)d.showModal()
    renderReviewQueue();render();query.focus();void action(refresh)
  }
  return {open,init,render,displayAssets,
    latestSource:(key:string)=>sourceIdentity(p.assets().values()).latest.get(key),
    sourceChanged:(hash:string)=>{const row=p.assets().get(hash);return !!row&&sourceIdentity(p.assets().values()).changed(row)},
    lookup:(hash:string,length:number)=>catalog?.lookup(hash,length)}
}
