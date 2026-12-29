// Run from frontend after the interactive browser checks.
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const kit='../docs/TenantOS-Kit/',dir=kit+'evidence/'
const load=p=>JSON.parse(readFileSync(p,'utf8').replace(/^\uFEFF/,''))
const catalogue=load(kit+'catalogue.json'),progress=load(kit+'progress.json')
const remount=load(dir+'remount.json')
const inputs=load(dir+'inputs.json')
const hashes=new Map(),urls=new Set()
const audit=catalogue.map(({id,title,source,links})=>{
 const entry=progress[id]
 const row={id,title,source,links,status:entry?.status||'open',target:entry?.target,
   check:entry?.check,result:entry?.result||entry?.reason,files:entry?.files,provenance:entry?.provenance}
 if(row.status!=='verified')return row
 assert.ok(row.files.every(p=>existsSync('../'+p)),id)
 assert.ok(row.provenance&&row.check&&row.result,id)
 if(['lab','both'].includes(row.target)){
   assert.ok(entry.demo.endsWith('#'+id)&&!urls.has(entry.demo),id)
   urls.add(entry.demo)
   row.demo=entry.demo
   row.resetInput=inputs[id]
   assert.ok(row.resetInput?.keyboardReset&&row.resetInput.touchReset,id)
   row.mobileReset=remount[id]
   const r=row.mobileReset
   assert.ok(r?.remounted&&r.content&&!r.overflow&&r.stageOverflow<=1&&!r.unnamed&&!r.errors.length,id)
   const hash=createHash('sha256').update(readFileSync(dir+id+'.png')).digest('hex')
   row.pngSha256=hash
   if(!hashes.has(hash))hashes.set(hash,[])
   hashes.get(hash).push(id)
 }
 return row
})
assert.equal(new Set(audit.map(r=>r.id)).size,787)
const identical=[...hashes.values()].filter(ids=>ids.length>1)
writeFileSync(dir+'audit.json',JSON.stringify({identical,audit},null,2)+'\n')
console.log(audit.length,urls.size,identical)
