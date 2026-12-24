import {createServer} from 'vite'
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('.',import.meta.url))
const dir=root+'../../docs/TenantOS-Kit/evidence/'
await mkdir(dir,{recursive:true})
const server=await createServer({root,envFile:false,configFile:false,server:{host:'127.0.0.1',port:4320,strictPort:true,hmr:false}})
let browser
try{
 await server.listen()
 browser=await chromium.launch()
 const page=await browser.newPage()
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.name))
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,180))})
 await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4320'?r.continue():r.abort())
 const cases={}
 const specs=JSON.parse(await (await import('node:fs/promises')).readFile(root+'type.json'))
 await page.goto('http://127.0.0.1:4320/#R05-001')
 for(const mode of ['no-preference','reduce']){
   await page.emulateMedia({reducedMotion:mode})
   await page.setViewportSize({width:mode==='reduce'?320:1280,height:900})
   for (const {id,effect} of specs.slice(Number(process.env.START||1)-1)){
     await page.evaluate(id=>location.hash=id,id)
     await page.locator('header').filter({hasText:id}).waitFor()
     const scene=page.locator('.specimen')
     const slider=page.getByRole('slider')
     await scene.waitFor()
     await slider.press('Home')
     assert.equal(await slider.inputValue(),'0')
     const signature=()=>scene.evaluate(el=>el.querySelector('canvas')?.toDataURL()||el.innerHTML.replace(/--t: [^;]+;/g,''))
     const before=await signature()
     await slider.fill('63')
     assert.equal(await slider.inputValue(),'63')
     if(id==='R05-072')await page.waitForFunction(()=>{const v=document.querySelector('video');return v?.readyState>=2&&!v.seeking&&v.currentTime>.8})
     const mid=await signature()
     assert.notEqual(mid===before,true,id+' static at midpoint')
     if(mode==='no-preference'){
       await scene.screenshot({path:dir+id+'.png'})
       if(await page.locator('.scrollType').count()){
         await page.locator('.scrollType').evaluate(el=>el.scrollTop=110)
         await page.waitForFunction(()=>document.querySelector('input[type=range]').value==='50')
       }
       await page.getByText('Play',{exact:true}).press('Enter')
       await page.waitForFunction(()=>document.querySelector('input[type=range]').value==='100')
     }else{
       assert.ok(await page.getByText('Manual preview').isDisabled())
       await slider.press('End')
     }
     assert.equal(await slider.inputValue(),'100')
     assert.ok((await signature())!==before||mid!==before)
     const checks='start, midpoint change, end, manual fallback'
     const result=effect+' · scrubbed with keyboard and checked autoplay completion'

     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),id)
     assert.deepEqual(errors,[])
     cases[id]={result,checks:effect+' · '+checks+' at desktop and reduced 320px'}
     console.log(id,mode,'PASS')
   }
 }
 if(!process.env.START)await writeFile(dir+'type.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
