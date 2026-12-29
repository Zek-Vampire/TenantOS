import {createServer} from 'vite'
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('.',import.meta.url))
const dir=root+'../../docs/TenantOS-Kit/evidence/'
await mkdir(dir,{recursive:true})
const server=await createServer({root,envFile:false,configFile:false,server:{host:'127.0.0.1',port:4341,strictPort:true,hmr:false}})
let browser
try{
 await server.listen()
 browser=await chromium.launch()
 const page=await browser.newPage()
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.name))
 page.on('console',m=>{if(m.type()==='error')errors.push('console')})
 await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4341'?r.continue():r.abort())

 const cases={}
 await page.goto('http://127.0.0.1:4341/#FX09-01')
 for(const width of [1280,320]){
   await page.setViewportSize({width,height:900})
   await page.emulateMedia({reducedMotion:width===320?'reduce':'no-preference'})
   for(const id of ["FX09-01","FX09-02","FX09-03","FX09-05"]){
     await page.evaluate(id=>location.hash=id,id)
     await page.locator('header').filter({hasText:id}).waitFor()
     const stage=page.locator('.spec')
     await stage.waitFor()
     const style=(locator,key)=>locator.evaluate((el,k)=>getComputedStyle(el)[k],key)
     const before=await style(stage,'backgroundColor')
     await stage.getByText('Switch palette').press('Enter')
     assert.notEqual(await style(stage,'backgroundColor'),before)

     const press=name=>stage.getByRole('button',{name,exact:true}).press('Enter')
     const snap=()=>stage.screenshot({path:dir+id+(width===320?'-mobile':'')+'.png'})
     switch(id){
       case 'FX09-01':
         await press('Dusk')
         assert.equal(await stage.locator('figcaption').innerText(),'Dusk')
         await stage.locator('figure img').evaluate(img=>img.decode())
         break
       case 'FX09-02':{
         await press('Enlarge lagoon')
         const dialog=stage.getByRole('dialog')
         await dialog.screenshot({path:dir+id+(width===320?'-mobile':'')+'.png'})
         await page.keyboard.press('Escape')
         await dialog.waitFor({state:'hidden'})
         assert.ok(await stage.getByText('Enlarge lagoon').evaluate(el=>el.getRootNode().activeElement===el))
         break
       }
       case 'FX09-03':{
         const player=stage.locator('video')
         assert.ok(await player.evaluate(v=>v.controls&&v.paused))
         await player.evaluate(async v=>{await v.play()})
         await page.waitForTimeout(180)
         assert.ok(await player.evaluate(v=>{v.pause();return v.paused&&v.currentTime>0}))
         break
       }
       default:{
         await stage.locator('img').evaluate(img=>img.decode())
         const pixel=()=>stage.locator('canvas').evaluate(c=>c.toDataURL())
         const before=await pixel()
         await stage.getByLabel('Horizontal crop').press('End')
         await stage.getByLabel('Crop size').press('Home')
         await stage.getByText('80 px square · x 400').waitFor()
         assert.notEqual(await pixel(),before)
       }
     }
     if(id!=='FX09-02')await snap()
     cases[id]=['','Select and decode Dusk','Modal, Escape and focus','Native play, time advance and pause','','Keyboard crop changes canvas pixels'][Number(id.slice(-1))]
     assert.ok(await stage.evaluate(el=>el.scrollWidth<=el.clientWidth),id)

     assert.deepEqual(errors,[])
     console.log(id,width,'PASS')
   }
 }
 await writeFile(dir+'media-tools.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
