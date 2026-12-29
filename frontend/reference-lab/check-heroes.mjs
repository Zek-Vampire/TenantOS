import {createServer} from 'vite'
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('.',import.meta.url))
const dir=root+'../../docs/TenantOS-Kit/evidence/'
await mkdir(dir,{recursive:true})
const server=await createServer({root,envFile:false,configFile:false,server:{host:'127.0.0.1',port:4330,strictPort:true,hmr:false}})
let browser
try{
 await server.listen()
 browser=await chromium.launch()
 const page=await browser.newPage()
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.name))
 page.on('console',m=>{if(m.type()==='error')errors.push('console')})
 await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4330'?r.continue():r.abort())
 const cases={}
 const specs=JSON.parse(await (await import('node:fs/promises')).readFile(root+'heroes.json'))
 await page.goto('http://127.0.0.1:4330/#R08-001')
 for(const mode of ['no-preference','reduce']){
   await page.emulateMedia({reducedMotion:mode})
   await page.setViewportSize({width:mode==='reduce'?320:1280,height:900})
   for (const {id,effect} of specs){
     await page.evaluate(id=>location.hash=id,id)
     await page.locator('header').filter({hasText:id}).waitFor()

     const scene=page.locator('.hero'),button=scene.getByRole('button')
     const n=Number(id.slice(-3))
     const state=()=>scene.evaluate(el=>{
       const art=el.querySelector('.hero-art'),a=art.firstElementChild
       const css=a&&getComputedStyle(a)
       return [null,getComputedStyle(el.querySelector('h2')).color,art.textContent,css?.borderRadius,css?.transform,
         a?.toDataURL?.(),css?.transform,css?.opacity,css?.backgroundPosition,art.textContent,
         a?.currentTime||getComputedStyle(art).background,css?.height,a?.scrollTop,css?.transform,css?.transform,
         getComputedStyle(el).display,css&&art.textContent][Number(el.classList[1].slice(1))]
     })
     await scene.waitFor()
     await page.mouse.move(0,0)
     await page.waitForTimeout(200)
     const before=await state()
     await button.press('Enter')
     await page.waitForTimeout(mode==='reduce'?100:670)
     assert.ok(before!==await state(),id+' unchanged')
     if(n===12){
       assert.equal(await state(),190)
       await scene.locator('.story').press('Home')
       await page.waitForFunction(()=>document.querySelector('.story').scrollTop===0)
     }
     if(mode==='no-preference')await scene.screenshot({path:dir+id+'.png'})
     if(n===10&&mode==='no-preference'){
       await page.getByRole('button',{name:'Pause',exact:true}).click()
       await page.waitForFunction(()=>document.querySelector('video').paused)
       await page.getByRole('button',{name:'Resume',exact:true}).click()
     }
     await page.getByRole('button',{name:'Reset',exact:true}).click()
     await page.locator('.hero[data-step="0"]').waitFor()
     const result=id+' changed via Enter and reset successfully'
     const checks='rendered property or content changed, remount, overflow and console'
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),id)
     assert.deepEqual(errors,[])
     cases[id]={result,checks:effect+' · '+checks+' at desktop and reduced 320px'}
     console.log(id,mode,'PASS')
   }
 }
 await writeFile(dir+'heroes.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
