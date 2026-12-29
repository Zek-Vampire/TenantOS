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
 const specs=JSON.parse(await (await import('node:fs/promises')).readFile(root+'vectors.json'))
 await page.goto('http://127.0.0.1:4347/#R12-001')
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
     const scene=page.locator('.vector-study')
     await scene.waitFor()
     const read=()=>scene.locator('svg').evaluate((svg,n)=>{
       const targets=['','rect:last-of-type','rect:last-of-type','path:nth-child(2)','circle','path:last-of-type','rect:last-of-type','linearGradient','ellipse','rect:last-of-type','linearGradient','rect:last-of-type','path:last-of-type','path','textPath','path','circle','feDisplacementMap','path','linearGradient','circle']
       const node=svg.querySelector(targets[n])
       return node.outerHTML.slice(0,210)
     },n)
     const before=await read()
     if(n===2)await scene.getByLabel('Workspace').fill('Atlas')
     if(!reduced){
       await press('Play')
       await page.waitForTimeout(210)
       await press('Stop')
       assert.notEqual(await read(),before)
       await scene.getByLabel('Frame').press('Home')
       for(let i=0;i<5;i++)await scene.getByLabel('Frame').press('PageUp')
       if(n===14)await scene.locator('.vector-scroll').evaluate(el=>el.scrollTop=105)
     }else await scene.getByText('Static preview').waitFor()
     const end=await read()
     if(!reduced)assert.notEqual(end,before)
     await snap(scene)
     if(!reduced){
       await scene.getByLabel('Frame').press('End')
       assert.equal(await scene.getByLabel('Frame').inputValue(),'100')
     }

     assert.ok(await scene.evaluate(el=>el.scrollWidth<=el.clientWidth+1),id)
     await press('Reset')
     await scene.waitFor()
     assert.deepEqual(errors,[])
     cases[id]??={effect}
     cases[id][mode]={before,end}
     console.log(id,mode,'PASS')
   }
 }
 await writeFile(dir+'vectors.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
