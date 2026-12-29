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
 const specs=JSON.parse(await (await import('node:fs/promises')).readFile(root+'gallery.json'))
 await page.goto('http://127.0.0.1:4347/#R10-001')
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
     const scene=page.locator('.gallery-study')
     await scene.waitFor()
     await page.mouse.move(0,0)
     const read=()=>scene.evaluate((el,n)=>{
       const img=el.querySelector('img')
       const style=img&&getComputedStyle(img)
       switch(n){
        case 1:case 14:return style.clipPath
        case 5:return style.left
        case 7:case 8:return el.querySelector('video').paused
        case 9:return el.querySelector('p').textContent
        case 10:return el.querySelector('.g-ratio').getAttribute('aria-busy')
        case 11:return getComputedStyle(el.querySelector('.g-lens')).left
        case 12:return el.querySelector('canvas').width
        case 13:return getComputedStyle(el.querySelector('.g-blur')).opacity
        case 15:case 16:return [...el.querySelectorAll('img')].map(i=>getComputedStyle(i).transform).join('|')
        default:return style.transform
       }
     },n)
     const before=await read()
     if(n===7||n===8){
       if(n===8)await press('Play offline preview')
       else if(!reduced)await scene.locator('video').hover()
       else await press('Play preview')
       await page.waitForFunction(()=>!document.querySelector('.gallery-study video')?.paused)
     }else if(n===9){
       if(!reduced){
         await page.waitForTimeout(300)
         assert.ok(await scene.locator('progress').evaluate(el=>el.value>0))
         await press('Pause tips')
       }
       await press('Next tip')
     }else if([3,5,11,15].includes(n)){
       if(!reduced){
         await scene.locator('.g-space').hover({position:{x:12,y:20}})
         assert.ok(Number(await scene.locator('input').inputValue())<20)
       }
       await scene.locator('input').press('End')
     }else await scene.locator('button').first().press('Enter')
     await page.waitForTimeout(n===16?570:440)
     const end=await read()
     if(reduced&&[3,5,15].includes(n))assert.equal(before,end)
     else assert.notEqual(before,end,id)
     await snap(n===8?scene.locator('dialog'):scene)
     if(n===8)await press('Close player')
     if(n===7)await press('Pause preview')
     if([7,8].includes(n))await page.waitForFunction(()=>document.querySelector('.gallery-study video')?.paused)

     assert.ok(await scene.evaluate(el=>el.scrollWidth<=el.clientWidth+1),id)
     await press('Reset')
     await scene.waitFor()
     assert.deepEqual(errors,[])
     cases[id]??={effect}
     cases[id][mode]={before,end}
     console.log(id,mode,'PASS')
   }
 }
 await writeFile(dir+'gallery.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
