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
 const specs=JSON.parse(await (await import('node:fs/promises')).readFile(root+'status.json'))
 await page.goto('http://127.0.0.1:4347/#R14-001')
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
     const scene=page.locator('.status-study')
     await scene.waitFor()
     const out=scene.locator('output')
     const before=await out.innerText()
     if(n<=10&&n!==3){
       if(n>=5)assert.ok(await scene.locator('.loading-shape i').count()>=2)
       await snap(scene)
     }
     if(n===18)await scene.locator('summary').press('Enter')
     else if(n===22)await scene.locator('.count-scroll').press('End')
     else await press('Run sample')
     await page.waitForTimeout(200)
     const end=await out.innerText()
     assert.notEqual(before,end)
     const win=scene.locator('.status-window')
     if(n<=2){
       await page.waitForTimeout(450)
       assert.ok(await win.locator('i').first().evaluate(e=>getComputedStyle(e).transform!=='none'))
     }else if(n===3){
       await press('Advance')
       await press('Advance')
       assert.equal(await win.locator('.checked').count(),3)
     }else if(n===12)assert.equal(await win.getByRole('progressbar').getAttribute('aria-valuenow'),'75')
     else if(n===19)assert.equal(await win.locator('circle').getAttribute('stroke-dashoffset'),'25')
     else if(n===20)assert.equal(await win.locator('li').count(),3)
     else if(n===21||n===22){
       if(!reduced)assert.ok(Number(await win.locator('.count').innerText())<218)
       await win.getByText('218',{exact:true}).waitFor()
     }else if(n===23)assert.equal(await win.locator('i').count(),3)
     else assert.ok((await win.innerText()).includes(end))
     if(n>10||n===3)await snap(scene)
     if(n===13||n===24)await win.locator('aside').waitFor({state:'hidden',timeout:5000})
     if(n===14)await press('Dismiss')

     assert.ok(await scene.evaluate(el=>el.scrollWidth<=el.clientWidth+1),id)
     await press('Reset')
     await scene.waitFor()
     assert.deepEqual(errors,[])
     cases[id]??={effect}
     cases[id][mode]={before,end}
     console.log(id,mode,'PASS')
   }
 }
 await writeFile(dir+'status.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
