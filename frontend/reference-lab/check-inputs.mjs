import {createServer} from 'vite'
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('.',import.meta.url))
const dir=root+'../../docs/TenantOS-Kit/evidence/'
await mkdir(dir,{recursive:true})
const server=await createServer({root,cacheDir:root+"node_modules/.vite-audit",envFile:false,configFile:false,server:{host:'127.0.0.1',port:4398,strictPort:true,hmr:false}})
let browser
try{
 await server.listen()
 browser=await chromium.launch()
 const page=await browser.newPage({hasTouch:true,reducedMotion:'reduce',viewport:{width:320,height:780}})
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.name))
 page.on('console',m=>{if(m.type()==='error')errors.push('console')})
 await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4398'?r.continue():r.abort())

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
 await page.goto('http://127.0.0.1:4398/')
 await page.getByLabel('Category').selectOption('ready')
 const ready=await page.locator('nav a').evaluateAll(links=>links.map(a=>a.hash.slice(1)))
 assert.deepEqual(ready.sort(),Object.keys(records).filter(id=>['lab','both'].includes(records[id].target)&&records[id].status==='verified').sort())

 await page.getByRole('button',{name:'Dark',exact:true}).tap()
 await page.getByLabel('Find a pattern').fill('RX')

 const prefix=process.argv[2]
 const results=prefix?await json(dir+'inputs.json'):{}
 const reset=page.locator('.tools button').filter({hasText:/^Reset$/})
 await page.setViewportSize({width:390,height:844})
 const subset=ready.filter(id=>!prefix||id.startsWith(prefix))
 assert.ok(subset.length)
 for(const id of subset){
   await page.evaluate(id=>location.replace('#'+id),id)
   await page.waitForFunction(id=>document.querySelector('main>header')?.textContent.endsWith('/ '+id),id)
   const original=await page.locator('.stage>article').elementHandle()
   await reset.press('Enter')
   assert.ok(await original.evaluate(el=>!el.isConnected),id)
   await original.dispose()
   const fresh=await page.locator('.stage>article').elementHandle()
   await reset.tap()
   assert.ok(await fresh.evaluate(el=>!el.isConnected),id)
   await fresh.dispose()
   assert.deepEqual(errors,[],id)
   results[id]={keyboardReset:true,touchReset:true}
   if(Object.keys(results).length%100===0)await writeFile(dir+'inputs.json',JSON.stringify(results,null,2))
 }
 await writeFile(dir+'inputs.json',JSON.stringify(results,null,2))
 console.log(subset.length,'keyboard and touchscreen resets')
}finally{await browser?.close();await server.close()}
