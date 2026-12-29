import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
const base=path.dirname(fileURLToPath(import.meta.url))
const load=f=>JSON.parse(fs.readFileSync(path.join(base,f),'utf8'))
const items=load('catalogue.json'), progress=load('progress.json')
const ids=new Set(items.map(x=>x.id))
if(ids.size!==787 || items.length!==787 || items.filter(x=>x.collection).length!==571) throw Error('Catalogue incomplete')
const args=process.argv.slice(2),root=args.find(x=>!x.startsWith('--'))
const priority=x=> /^R(2[2-9]|30|G)$/.test(x.id)?0:/^[UFR]00$/.test(x.id)?1:/^U/.test(x.id)?2:/^F/.test(x.id)?3:/^RX/.test(x.id)?5:4
const ready=[],blocked=[],invalid=[],done=[]
for(const id of Object.keys(progress)) if(!ids.has(id))invalid.push(id)
const good=s=>typeof s==='string' && s.trim().length>2 && !/^(todo|pending|tbd|n\/a)$/i.test(s.trim())
for(const item of items.sort((a,b)=>priority(a)-priority(b))){
 const id=item.id,p=progress[id]
 if(!p||p.status==='open'){ready.push(item);continue}
 if(p.status==='blocked'&&good(p.reason)){blocked.push(id);continue}
 if(p.status!=='verified'||!['app','lab','both','review'].includes(p.target)||!good(p.result)||!good(p.check)||!good(p.provenance)||!Array.isArray(p.files)||!p.files.length||!p.files.every(f=>good(f)&&!path.isAbsolute(f)&&!f.split(/[\\/]/).includes('..')&&(!root||fs.statSync(path.join(root,f),{throwIfNoEntry:false})?.isFile()))||(/^(R\d\d-|RX|FX|FA|F\d+\.)/.test(id)&&(p.target==='review'||!good(p.demo))))invalid.push(id)
 else done.push(id)
}
console.log({verified:done.length,total:items.length,open:ready.length,blocked,invalid})
console.log(ready.slice(0,6).map(x=>[x.id,x.title,x.source].join('  ')).join('\n'))
if(invalid.length || (args.includes('--strict')&&(!root||done.length!==items.length)))process.exitCode=1
