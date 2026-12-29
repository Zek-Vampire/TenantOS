import {createServer} from 'vite'
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('.',import.meta.url))
const dir=root+'../../docs/TenantOS-Kit/evidence/'
await mkdir(dir,{recursive:true})
const server=await createServer({root,cacheDir:root+"node_modules/.vite-audit",envFile:false,configFile:false,server:{host:'127.0.0.1',port:4397,strictPort:true,hmr:false}})
let browser
try{
 await server.listen()
 browser=await chromium.launch()
 const page=await browser.newPage({hasTouch:true,reducedMotion:'reduce',viewport:{width:320,height:780}})
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.name))
 page.on('console',m=>{if(m.type()==='error')errors.push('console')})
 await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4397'?r.continue():r.abort())

 const {readFile,stat}=await import('node:fs/promises')
 const json=async path=>JSON.parse(await readFile(path,'utf8'))
 const cat=await json(dir+'../catalogue.json')
 const records=await json(dir+'../progress.json')
 const index=await json(root+'index.json')
 assert.equal(cat.length,787)
 assert.equal(new Set(cat.map(x=>x.id)).size,787)
 assert.equal(cat.filter(c=>c.collection).length,571)
 for(const [i,c] of cat.entries()){
   for(const name of ['id','title','group','source'])assert.equal(index[i][name],c[name],c.id)
 }
 await page.goto('http://127.0.0.1:4397/')
 await page.getByLabel('Category').selectOption('ready')
 const ready=await page.locator('nav a').evaluateAll(links=>links.map(a=>a.hash.slice(1)))
 assert.deepEqual(ready.sort(),Object.keys(records).filter(id=>['lab','both'].includes(records[id].target)&&records[id].status==='verified').sort())

 await page.getByRole('button',{name:'Dark',exact:true}).tap()
 await page.getByLabel('Find a pattern').fill('RX')
 const prefix=process.argv[2]
 const results=prefix?await json(dir+'remount.json'):{}
 const subset=ready.filter(id=>!prefix||id.startsWith(prefix))
 assert.ok(subset.length)
 for(const id of subset){
   const start=errors.length
   const row=await page.evaluate(async id=>{
     const frame=()=>new Promise(r=>requestAnimationFrame(r))
     location.replace('#'+id)
     for(let j=0;j<120&&!document.querySelector('main>header')?.textContent.endsWith('/ '+id);j++)await frame()
     const stage=()=>document.querySelector('.stage>article')
     const prior=stage()
     if(!prior||!document.querySelector('main>header').textContent.endsWith('/ '+id))throw Error(id)
     const reset=[...document.querySelectorAll('main button')].find(b=>b.textContent==='Reset')
     reset.click()
     await frame()
     await frame()
     const node=stage()
     return {remounted:!prior.isConnected&&node!==prior,content:!!node.childElementCount,
       overflow:document.documentElement.scrollWidth-innerWidth,stageOverflow:node.scrollWidth-node.clientWidth,
       unnamed:[...node.querySelectorAll('button')].filter(b=>!b.innerText.trim()&&!b.title&&!b.getAttribute('aria-label')&&!b.getAttribute('aria-labelledby')&&!b.querySelector('svg title')).length}
   },id)
   row.errors=errors.slice(start)
   results[id]=row
   if(!row.remounted||!row.content||row.overflow||row.stageOverflow>1||row.unnamed||row.errors.length)console.log(id,row)
   if(Object.keys(results).length%50===0)await writeFile(dir+'remount.json',JSON.stringify(results,null,2))
 }
 await writeFile(dir+'remount.json',JSON.stringify(results,null,2))
 assert.deepEqual(errors,[])
 assert.ok(Object.values(results).every(r=>r.remounted&&r.content&&!r.overflow&&r.stageOverflow<=1&&!r.unnamed))
 console.log(subset.length,'remounts')
}finally{await browser?.close();await server.close()}
