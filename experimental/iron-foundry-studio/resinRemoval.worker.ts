import { convertResinRemoval, type ResinRemovalRequest } from './resinRemoval'
self.onmessage=async(event:MessageEvent<ResinRemovalRequest>)=>{
  const result=await convertResinRemoval(event.data)
  ;(self as unknown as {postMessage(message:unknown, transfer:Transferable[]):void}).postMessage(result,result.ok?[result.stl]:[])
}
