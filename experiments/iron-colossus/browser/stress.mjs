// Synthetic throughput and repeated real-scene load, NOT new art or a printer fixture.
// Writes only inside a fresh temp directory. Remove its contents after testing.
import { resolve } from 'node:path'
import { mkdtemp, open, readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
const root=await mkdtemp(resolve(tmpdir(),'col-stress-'))
const jobs=[]
async function generate(label,n,operation,make) {
  const file=resolve(root,label+'.stl')
  const out=await open(file,'wx')
  const h=createHash('sha256')
  const emit=async b=>{h.update(b);await out.writeFile(b)}
  try {
    const header=Buffer.alloc(84)
    header.writeUInt32LE(n,80)
    await emit(header)
    await make(emit)
  } finally {await out.close()}
  jobs.push({file,submittedHash:h.digest('hex'),operations:[operation]})
}
if(process.argv[2]) {
  const src=await readFile(process.argv[2])
  if(createHash('sha256').update(src).digest('hex')!=='77099d0aa6571206ba9681894eb67ece6c2d18a7ae7b2e0e7922747025041390')
    throw Error('Expected OpenForge circle_floor_1.stl.')
  // Separate copies in a row, native artwork on each; cuts test real relief.
  for(const copies of [2,5]) {
    await generate(copies+'-separate-floors',copies*src.readUInt32LE(80),
      {op:'cut',normal:[0,0,1],point:[0,0,4.746095180511475]},async emit=>{
        for(let i=0;i<copies;i++){
          const b=Buffer.from(src.subarray(84))
          for(let p=12;p<b.length;p+=50)for(const x of [p,p+12,p+24])b.writeFloatLE(b.readFloatLE(x)+i*102,x)
          await emit(b)
        }
      })
  }
} else {
  const block=Buffer.alloc(50*10000)
  for(let p=0;p<block.length;p+=50) for(const i of [8,24,40]) block.writeFloatLE(1,p+i)
  await generate('repeated-not-a-solid',5500000,
    {op:'transform',matrix:[1,0,0,10,0,-1,0,0,0,0,1,0,0,0,0,1]}, async emit=>{
      for(let i=0;i<550;i++)await emit(block)
    })
}
console.log(JSON.stringify(jobs,null,2))
