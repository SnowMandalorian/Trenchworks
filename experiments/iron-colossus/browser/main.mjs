import {run} from './client.mjs'
const $=id=>document.getElementById(id)
let controller
$('cancel').onclick=()=>controller?.abort()
document.onkeydown=e=>{if(e.key==='Escape') controller?.abort()}
function clear() {
  for(const id of ['out','json']) {
    const link=$(id)
    if(link.hasAttribute('href')) URL.revokeObjectURL(link.href)
    link.removeAttribute('href')
    link.hidden=true
  }
  $('report').textContent=''
}
for(const id of ['source','tool','recipe']) $(id).oninput=()=>{clear();$('status').textContent='Ready.'}
$('run').onclick=async()=>{
  clear()
  controller=new AbortController()
  const edit=['run','source','tool','recipe','preset']
  edit.forEach(id=>$(id).disabled=true)
  $('cancel').disabled=false
  $('status').textContent='Starting…'
  try {
    const job={source:$('source').files[0],tool:$('tool').files[0],recipe:JSON.parse($('recipe').value)}
    const {blob,receipt}=await run(job,controller.signal,(read,total)=>{
      $('status').textContent=read===total?'Finalizing…':'Reading '+read+' / '+total
    })
    $('report').textContent=JSON.stringify(receipt,null,2)
    if(blob) $('out').href=URL.createObjectURL(blob)
    $('json').href=URL.createObjectURL(new Blob([$('report').textContent],{type:'application/json'}))
    $('out').hidden=!blob
    $('json').hidden=false
    $('status').textContent=blob?'Working copy ready.':'Index measured. No geometry exported.'
  }catch(e){
    clear()
    $('status').textContent=e.name==='AbortError'?'Cancelled.':'Failed: '+e.message
  }finally{
    controller=undefined
    edit.forEach(id=>$(id).disabled=false)
    $('cancel').disabled=true
  }
}

$('preset').onchange=()=>{
  const op=$('preset').value
  const opts={
    index:{},transform:{matrix:[1,0,0,1,0,1,0,0,0,0,1,0,0,0,0,1]},component:{index:0},
    cut:{normal:[0,0,1],point:[0,0,3.25]},crop:{min:[0,0,0],max:[50,50,25]},
    union:{toolSha256:'paste-tool-hash'},subtract:{toolSha256:'paste-tool-hash'},
    intersect:{toolSha256:'paste-tool-hash'}
  }
  $('recipe').value=JSON.stringify({version:1,operations:[{op,...opts[op]}]},null,2)
  $('recipe').dispatchEvent(new Event('input'))
}
