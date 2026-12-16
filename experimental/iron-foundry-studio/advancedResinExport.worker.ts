// Renderer-side packaging only. No native APIs or provider access.
import {buildAuthoredA1_02Project,buildAuthoredStlPair} from './resin3mf'
self.onmessage=(e:MessageEvent<{miniature:Uint8Array; supports:Uint8Array;name:string;key:string;pair:boolean}>)=>{
 const {miniature,supports,name,key,pair}=e.data
 try{
   // Never use the pair as a workaround for an assembly that fails A1 checks.
   const assembly=buildAuthoredA1_02Project(miniature,supports,name)
   self.postMessage({key,file:pair?buildAuthoredStlPair(miniature,supports):assembly})
 }catch(err){
   self.postMessage({key,error:err instanceof Error?err.message:'Could not prepare this A1 assembly.'})
 }
}
