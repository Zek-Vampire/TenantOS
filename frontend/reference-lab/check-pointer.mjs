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
 const specs=JSON.parse(await (await import('node:fs/promises')).readFile(root+'pointer.json'))
 await page.goto('http://127.0.0.1:4347/#R11-001')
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
     const scene=page.locator('.pointer-study')
     const button=scene.locator('.pointer-field')
     await button.waitFor()
     await page.mouse.move(0,0)
     const read=()=>button.evaluate((el,n)=>{
       const child=el.firstElementChild
       switch(n){
        case 1:case 10:case 11:return child.style.left
        case 2:case 14:return child.style.transform
        case 3:case 12:return el.getAnimations({subtree:true}).length
        case 4:case 19:return child.lastElementChild.style.left
        case 5:return el.querySelector('path').getAttribute('stroke-dashoffset')
        case 6:return child.style.transform
        case 7:return el.querySelector('b').style.transform
        case 8:return child.className
        case 9:return el.querySelector('b').style.left
        case 13:case 16:case 17:return el.querySelectorAll('i').length
        case 15:return child.style.clipPath
        case 18:return child.textContent
        case 20:return el.lastElementChild.style.transform
        case 21:return child.style.opacity
       }
     },n)
     const before=await read()
     if(n===9){
       await scene.getByRole('tab',{name:'Day'}).press('ArrowRight')
       assert.equal(await scene.getByRole('tabpanel').innerText(),'390 requests')
     }else if([3,6,7,8,12,13,16,17,18].includes(n)){
       await button.press('Enter')
     }else{
       await button.hover({position:{x:42,y:62}})
       if(reduced)assert.equal(await read(),before)
       await button.press(n===21?'Enter':'ArrowRight')
     }
     await page.waitForTimeout(110)
     const end=await read()
     if(!reduced||[7,8,9,18,21].includes(n))assert.notEqual(end,before,id)
     else assert.equal(end,before,id)
     await snap(scene)
     if(!reduced&&[3,12,13,16,17].includes(n)){
       await page.waitForTimeout(950)
       assert.equal(await button.evaluate(e=>e.getAnimations({subtree:true}).filter(a=>a.playState==='running').length),0)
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
 await writeFile(dir+'pointer.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
