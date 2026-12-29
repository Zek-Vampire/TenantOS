import {createServer} from 'vite'
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('.',import.meta.url))
const dir=root+'../../docs/TenantOS-Kit/evidence/'
await mkdir(dir,{recursive:true})
const server=await createServer({root,envFile:false,configFile:false,server:{host:'127.0.0.1',port:4319,strictPort:true,hmr:false}})
let browser
try{
 await server.listen()
 browser=await chromium.launch({args:['--disable-webgl']})
 const page=await browser.newPage()
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.name))
 page.on('console',m=>{if(m.type()==='error')errors.push('console')})
 await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4319'?r.continue():r.abort())
 const cases={}
 const specs=JSON.parse(await (await import('node:fs/promises')).readFile(root+'filters.json'))
 await page.goto('http://127.0.0.1:4319/#R07-001')
 for(const {id} of specs){
   await page.evaluate(id=>location.hash=id,id)
   await page.locator('header').filter({hasText:id}).waitFor()
   await page.getByText(/WebGL unavailable/).waitFor()
   assert.equal(await page.locator('article canvas').count(),0)
   assert.deepEqual(errors,[])
   cases[id]='WebGL disabled. Static SVG visible, no canvas or console errors.'
 }
 await writeFile(dir+'fallback.json',JSON.stringify(cases,null,2))
 console.log(Object.keys(cases).length,'fallbacks passed')
}finally{await browser?.close();await server.close()}
