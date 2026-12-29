import {createServer} from 'vite'
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('.',import.meta.url))
const dir=root+'../../docs/TenantOS-Kit/evidence/'
await mkdir(dir,{recursive:true})
const server=await createServer({root,envFile:false,configFile:false,server:{host:'127.0.0.1',port:4327,strictPort:true,hmr:false}})
let browser
try{
 await server.listen()
 browser=await chromium.launch()
 const page=await browser.newPage()
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.name))
 page.on('console',m=>{if(m.type()==='error')errors.push('console')})
 await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4327'?r.continue():r.abort())

 await page.addInitScript(()=>{
   const start=window.setInterval,stop=window.clearInterval
   const pending=new Set()
   window.intervalCount=()=>pending.size
   window.setInterval=(...args)=>{
     const id=start(...args)
     pending.add(id)
     return id
   }
   window.clearInterval=id=>{pending.delete(id);stop(id)}
 })
 await page.goto('http://127.0.0.1:4327/#FA1')
 const go=async id=>{
   await page.evaluate(id=>location.hash=id,id)
   await page.locator('header').filter({hasText:id}).waitFor()
 }
 const button=name=>page.getByRole('button',{name,exact:true})
 const base=await page.evaluate(()=>window.intervalCount())
 const runs=[]
 for(const width of [1440,320,768,390]){
   await page.setViewportSize({width,height:880})
   await go('R07-004')
   const canvas=await page.locator('article canvas').elementHandle()
   await button('Play').press('Enter')
   await page.waitForFunction(base=>window.intervalCount()>base,base)
   await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'))})
   const slider=page.getByRole('slider')
   const frozen=await slider.inputValue()
   await page.waitForTimeout(250)
   assert.equal(await slider.inputValue(),frozen)
   await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))})
   await page.waitForFunction(value=>document.querySelector('input[type=range]').value!==value,frozen)
   await go('R08-010')
   await page.waitForFunction(base=>window.intervalCount()===base,base)
   assert.ok(await canvas.evaluate(el=>el.getContext('webgl2').isContextLost()))
   await canvas.dispose()
   const video=await page.locator('article video').elementHandle()
   await button('Play').press('Enter')
   await page.waitForFunction(()=>document.querySelector('video').currentTime>0)
   await go('R08-012')
   await page.waitForFunction(v=>v.paused,video)
   await video.dispose()
   const story=page.locator('.story')
   const top=()=>story.evaluate(el=>el.firstChild.getBoundingClientRect().top-el.getBoundingClientRect().top)
   const initial=await top()
   for(const y of [190,380,0]){
     await story.evaluate((el,y)=>el.scrollTop=y,y)
     assert.equal(await top(),initial)
   }
   assert.deepEqual(errors,[])
   runs.push({width,intervalsAfterTeardown:base,shaderDisposed:true,hiddenFrameHeld:true,mediaStopped:true,pinDrift:0})
 }
 await writeFile(dir+'lifecycle.json',JSON.stringify(runs,null,2))
 console.log(runs)
}finally{await browser?.close();await server.close()}
