import {createServer} from 'vite'
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('.',import.meta.url))
const dir=root+'../../docs/TenantOS-Kit/evidence/'
await mkdir(dir,{recursive:true})
const server=await createServer({root,envFile:false,configFile:false,server:{host:'127.0.0.1',port:4331,strictPort:true,hmr:false}})
let browser
try{
 await server.listen()
 browser=await chromium.launch()
 const page=await browser.newPage()
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.name))
 page.on('console',m=>{if(m.type()==='error')errors.push('console')})
 await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4331'?r.continue():r.abort())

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
 await page.goto('http://127.0.0.1:4331/')
 await page.getByLabel('Category').selectOption('ready')
 const ready=await page.locator('nav a').evaluateAll(links=>links.map(a=>a.hash.slice(1)))
 assert.deepEqual(ready.sort(),Object.keys(records).filter(id=>['lab','both'].includes(records[id].target)&&records[id].status==='verified').sort())
 for(const id of ready){
   const png=await stat(dir+id+'.png')
   assert.ok(png.size>100,id)
   assert.ok(records[id].demo.endsWith('#'+id),id)
 }
 assert.deepEqual(errors,[])
 const summary={catalogue:cat.length,interactive:ready.length,motion:cat.filter(c=>ready.includes(c.id)&&c.collection).length}
 await writeFile(dir+'registry.json',JSON.stringify(summary,null,2))
 console.log(summary)
}finally{await browser?.close();await server.close()}
