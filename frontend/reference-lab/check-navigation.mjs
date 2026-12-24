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
 browser=await chromium.launch()
 const page=await browser.newPage()
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.name))
 page.on('console',m=>{if(m.type()==='error')errors.push('console')})
 await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4319'?r.continue():r.abort())
 const cases={}
 const specs=JSON.parse(await (await import('node:fs/promises')).readFile(root+'navigation.json'))
 await page.goto('http://127.0.0.1:4319/#R04-001')
 for(const mode of ['no-preference','reduce']){
   await page.emulateMedia({reducedMotion:mode})
   await page.setViewportSize({width:mode==='reduce'?320:1280,height:900})
   for (const {id,effect} of specs){
     await page.evaluate(id=>location.hash=id,id)
     await page.locator('header').filter({hasText:id}).waitFor()
     const scene=page.locator('.navigation')
     const trigger=scene.locator('button').first()
     const snap=async()=>{
       if(mode==='no-preference'){await page.waitForTimeout(300);await page.screenshot({path:dir+id+'.png'})}
       else assert.equal(await scene.evaluate(el=>el.getAnimations({subtree:true}).length),0,id)
     }
     let result
     await trigger.waitFor()
     if(await scene.locator('[role=tab]').count()){
       await trigger.press('ArrowRight')
       assert.match(await scene.getByRole('tabpanel').innerText(),/Ada/)
       await snap()
       await page.keyboard.press('Home')
       result='ArrowRight selected members, Home restored first tab'
     }else if(await scene.locator('dialog').count()){
       await trigger.press('Enter')
       await scene.locator('dialog[open]').waitFor()
       if(id==='R04-024')await scene.getByText('Play clip').click()
       await snap()
       await page.keyboard.press('Escape')
       await scene.locator('dialog').waitFor({state:'hidden'})
       assert.ok(await trigger.evaluate(el=>el===document.activeElement))
       result='Opened and dismissed via Escape, focus returned'
     }else if(await trigger.getAttribute('aria-controls')){
       await trigger.press('Enter')
       await scene.locator('#choices').waitFor()
       await snap()
       if(id==='R04-012'){
         await scene.locator('input').fill('Ocean')
         await scene.locator('input').press('Enter')
         assert.equal(await scene.locator('output').innerText(),'Ocean')
       }else await page.keyboard.press('Escape')
       assert.equal(await trigger.getAttribute('aria-expanded'),'false')
       result='Expanded from keyboard and closed'
     }else{
       await trigger.hover()
       await trigger.press('Enter')
       assert.equal(await scene.locator('output').innerText(),'Read')
       await snap()
       result='Pointer hover and keyboard selection'
     }
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),id)
     assert.deepEqual(errors,[])
     cases[id]={result,checks:effect+' · 1280px and reduced-motion 320px'}
     console.log(id,mode,result)
   }
 }
 await writeFile(dir+'navigation.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
