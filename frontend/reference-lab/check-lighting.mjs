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
 const page=await browser.newPage({hasTouch:true})
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',e=>{console.log(e.message);errors.push(e.message)})
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,450))})
 await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4347'?r.continue():r.abort())
 const cases={}
 const specs=JSON.parse(await (await import('node:fs/promises')).readFile(root+'lighting.json'))
 await page.goto('http://127.0.0.1:4347/#R20-001')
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
     const scene=page.locator('.light-study'),canvas=scene.locator('canvas[data-engine=ready]')
     await canvas.waitFor({timeout:15000}).catch(e=>{console.log(errors);throw e})
     const control=scene.locator('input[type=range]').first()
     const pixels=()=>canvas.evaluate(el=>el.toDataURL())
     const data=()=>canvas.evaluate(el=>({...el.dataset}))
     const before=await data(),initial=await pixels()
     assert.ok(+before.calls>0,id)
     await control.tap()
     assert.ok(Number(await control.inputValue())>0,id+' touch')
     await control.press('Home')
     await control.press('PageUp')
     await page.waitForTimeout(70)

     await control.press('End')
     await page.waitForTimeout(90)
     const end=await data()
     assert.ok((await pixels())!==initial,id+' changed pixels')
     await control.press('Home')
     for(let j=0;j<4;j++)await control.press('PageUp')
     await page.waitForTimeout(70)
     await snap(scene)

     assert.ok(await scene.evaluate(el=>el.scrollWidth<=el.clientWidth+1),id)
     await press('Reset')
     await canvas.waitFor({timeout:15000})
     assert.equal(await control.inputValue(),'0')
     assert.deepEqual(errors,[])
     cases[id]??={effect}
     cases[id][mode]={before,end}
     console.log(id,mode,'PASS')
   }
 }
 await writeFile(dir+'lighting.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
