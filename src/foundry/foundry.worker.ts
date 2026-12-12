import {ingest,type Listing} from './library'
type Job={action:'inspect';file:File;info:Partial<Listing>}
async function execute(j:Job){
 if(j.action==='inspect')return (await ingest(j.file.name,j.file,j.info)).asset
 throw Error('Unknown operation.')
}
self.onmessage=async({data}:MessageEvent<Job>)=>{
 try{self.postMessage({value:await execute(data)})}catch(e){self.postMessage({error:String(e)})}
}
