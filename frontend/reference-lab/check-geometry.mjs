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
 const specs=JSON.parse(await (await import('node:fs/promises')).readFile(root+'geometry.json'))
 await page.goto('http://127.0.0.1:4347/#R19-001')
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
     const scene=page.locator('.mesh-study'),canvas=scene.locator('canvas[data-engine=ready]')
     await canvas.waitFor({timeout:15000})
     const control=scene.locator('input[type=range]').first()
     const pixels=()=>canvas.evaluate(el=>el.toDataURL())
     const data=()=>canvas.evaluate(el=>({...el.dataset}))
     const before=await data(),initial=await pixels()
     assert.ok(+before.calls>0,id)
     await control.press('PageUp')
     await page.waitForTimeout(70)
     if(n>=7&&n<=9){
       await canvas.click()
       await scene.getByText('Cube 5').waitFor()
     }
     if(n===14)assert.ok(+before.decoded>0)
     if(n===16)assert.equal(before.lod,'0')
     if(n===22)assert.ok(await pixels()!==initial,'walk cycle stride')
     await control.press('End')
     await page.waitForTimeout(90)
     const end=await data()
     assert.equal((await pixels())===initial,n===22,id+' only the full walk loop returns to its starting pose')
     await control.press('Home')
     for(let j=0;j<4;j++)await control.press('PageUp')
     await page.waitForTimeout(70)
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
 await writeFile(dir+'geometry.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
