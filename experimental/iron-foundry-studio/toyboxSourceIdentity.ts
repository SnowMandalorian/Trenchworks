export type VerifiedSource = {key:string;version:string;path:string;checkedAt:number}
type Row = {hash:string;toybox?:{verifiedSources?:VerifiedSource[]}}

export function mergeVerifiedSources(rows:VerifiedSource[], added:VerifiedSource[]) {
  const byKey=new Map(rows.map(r=>[r.key,r]))
  for(const r of added)if((byKey.get(r.key)?.checkedAt??-1)<=r.checkedAt)byKey.set(r.key,r)
  return [...byKey.values()].sort((a,b)=>a.checkedAt-b.checkedAt).slice(-128)
}

export function sourceIdentity(rows:Iterable<Row>){
  const latest=new Map<string,VerifiedSource & {hash:string}>()
  for(const {hash,toybox} of rows)for(const r of toybox?.verifiedSources??[]){
    const old=latest.get(r.key)
    if(!old||old.checkedAt<r.checkedAt)latest.set(r.key,{...r,hash})
  }
  return {
    latest,
    changed(row:Row){return (row.toybox?.verifiedSources??[]).some(r=>{
      const now=latest.get(r.key)
      return !!now&&now.checkedAt>r.checkedAt&&now.hash!==row.hash
    })},
  }
}
