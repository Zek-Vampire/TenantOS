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
 const specs=JSON.parse(await (await import('node:fs/promises')).readFile(root+'filters.json'))
 await page.goto('http://127.0.0.1:4319/#R07-001')
 for(const mode of ['no-preference','reduce']){
   await page.emulateMedia({reducedMotion:mode})
   await page.setViewportSize({width:mode==='reduce'?320:1280,height:900})
   for (const {id,effect} of specs){
     await page.evaluate(id=>location.hash=id,id)
     await page.locator('header').filter({hasText:id}).waitFor()
     const sample=page.locator('article canvas, article svg').first()
     await sample.waitFor()
     const signature=()=>sample.evaluate(el=>{
       if(el.tagName!=='CANVAS')return el.outerHTML
       return el.toDataURL()
     })
     const slider=page.getByRole('slider')
     await slider.press('Home')
     await page.waitForTimeout(80)
     const before=await signature()
     await slider.fill('62')
     await page.waitForTimeout(90)
     const mid=await signature()
     assert.ok(before!==mid,id+' static')
     if(mode==='no-preference'){
       await sample.screenshot({path:dir+id+'.png'})
       await page.getByRole('button',{name:'Play',exact:true}).press('Enter')
       await page.waitForFunction(()=>document.querySelector('input[type=range]').value!=='62')
       await page.getByRole('button',{name:'Hold',exact:true}).press('Enter')
     }else assert.ok(await page.getByText('Static',{exact:true}).isDisabled())
     await slider.press('End')
     assert.equal(await slider.inputValue(),'100')
     const checks='pixel or SVG change, play/hold, static keyboard frames'
     const result=id+' · frame changed and reached 100%'

     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),id)
     assert.deepEqual(errors,[])
     cases[id]={result,checks:effect+' · '+checks+' at desktop and reduced 320px'}
     console.log(id,mode,'PASS')
   }
 }
 await writeFile(dir+'filters.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
