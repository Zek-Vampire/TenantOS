import {createServer} from 'vite'
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('.',import.meta.url))
const dir=root+'../../docs/TenantOS-Kit/evidence/'
await mkdir(dir,{recursive:true})
const server=await createServer({root,envFile:false,configFile:false,server:{host:'127.0.0.1',port:4347,strictPort:true,hmr:false}})
let browser
try{
 await server.listen()
 browser=await chromium.launch()
 const page=await browser.newPage()
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.name))
 page.on('console',m=>{if(m.type()==='error')errors.push('console')})
 await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4347'?r.continue():r.abort())
 const cases={}
 const specs=JSON.parse(await (await import('node:fs/promises')).readFile(root+'charts.json'))
 await page.goto('http://127.0.0.1:4347/#R15-001')
 for(const mode of ['no-preference','reduce']){
   await page.emulateMedia({reducedMotion:mode})
   await page.setViewportSize({width:mode==='reduce'?320:1280,height:900})
   for (const {id,effect} of specs){
     await page.evaluate(id=>location.hash=id,id)
     await page.locator('header').filter({hasText:id}).waitFor()



     const n=Number(id.slice(-3)),reduced=mode==='reduce'
     const snap=el=>el.screenshot({path:dir+id+(reduced?'-mobile':'')+'.png'})
     const press=name=>page.getByRole('button',{name,exact:true}).press('Enter')
     const css=(el,k)=>el.evaluate((e,key)=>getComputedStyle(e)[key],k)
     const scene=page.locator('.data-study')
     await scene.waitFor()
     const out=scene.locator('output'),before=await out.innerText()
     const picture=()=>scene.evaluate(el=>el.querySelector('svg,pre,time,ol,.number-window,.spatial,button').outerHTML)
     const first=await picture()
     if(n===9){
       await press('Start')
       await scene.locator('time').getByText('0:01').waitFor()
       await press('Stop')
     }else if(n===10){
       await press('Vote Export')
       await press('Vote Export')
       assert.ok((await scene.locator('button').first().innerText()).includes('Export'))
     }else if(n===17){
       await scene.getByRole('region').press('End')
       await scene.getByText('100% read').waitFor()
     }else await press('Change data')
     const end=await out.innerText()
     assert.notEqual(before,end,id)
     if(n===14&&!reduced){
       await page.waitForTimeout(90)
       const mid=await picture()
       assert.notEqual(mid,first)
       await page.waitForTimeout(290)
       assert.notEqual(mid,await picture())
     }
     assert.notEqual(await picture(),first,id)
     await page.waitForTimeout(510)
     await snap(scene)

     assert.ok(await scene.evaluate(el=>el.scrollWidth<=el.clientWidth+1),id)
     await press('Reset')
     await scene.waitFor()
     assert.deepEqual(errors,[])
     cases[id]??={effect}
     cases[id][mode]={before,end}
     console.log(id,mode,'PASS')
   }
 }
 await writeFile(dir+'charts.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
