import {createServer} from 'vite'
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('.',import.meta.url))
const dir=root+'../../docs/TenantOS-Kit/evidence/'
await mkdir(dir,{recursive:true})
const server=await createServer({root,envFile:false,configFile:false,server:{host:'127.0.0.1',port:4346,strictPort:true,hmr:false}})
let browser
try{
 await server.listen()
 browser=await chromium.launch()
 const page=await browser.newPage()
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.name))
 page.on('console',m=>{if(m.type()==='error')errors.push('console')})
 await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4346'?r.continue():r.abort())
 const cases={}
 const specs=JSON.parse(await (await import('node:fs/promises')).readFile(root+'scroll.json'))
 await page.goto('http://127.0.0.1:4346/#R09-001')
 for(const mode of ['no-preference','reduce']){
   await page.emulateMedia({reducedMotion:mode})
   await page.setViewportSize({width:mode==='reduce'?320:1280,height:900})
   for (const {id,effect} of specs){
     await page.evaluate(id=>location.hash=id,id)
     await page.locator('header').filter({hasText:id}).waitFor()


     const n=Number(id.slice(-3)),reduced=mode==='reduce'
     const scene=page.locator('.scroll-demo'),pin=scene.locator('.sc-pin')
     await pin.waitFor()
     const value=()=>pin.evaluate((el,n)=>{
       const first=el.firstElementChild
       const css=getComputedStyle(first)
       switch(n){
         case 1:case 12:return css.clipPath
         case 2:return getComputedStyle(el.lastElementChild).transform
         case 3:return el.querySelector('progress').value
         case 4:return css.letterSpacing
         case 5:return css.filter
         case 6:return css.opacity
         case 7:return [...el.querySelectorAll('p')].map(p=>p.style.opacity).join(',')
         case 8:return [...el.querySelectorAll('span')].filter(p=>p.style.opacity==='1').length
         case 9:case 17:return el.textContent
         case 10:return el.querySelector('circle').getAttribute('stroke-dashoffset')
         case 13:return [...el.children].map(x=>x.style.transform).join(',')
         case 15:return first.alt
         case 16:return [...el.querySelectorAll('i')].filter(i=>i.style.opacity==='1').length
         case 18:return el.lastElementChild.style.transform
         case 20:return el.querySelector('img').style.width
         case 21:return el.querySelector('span').style.transform
         default:return css.transform
       }
     },n)
     const before=await value()
     const capture=()=>scene.screenshot({path:dir+id+(reduced?'-mobile':'')+'.png'})
     let mid,end
     if(n>=16&&n<=18){
       await scene.getByRole('button').press('Enter')
       if(!reduced){
         await page.waitForTimeout(135)
         await page.getByRole('button',{name:'Pause',exact:true}).click()
         mid=await scene.locator('output').innerText()
         await page.waitForTimeout(100)
         assert.equal(await scene.locator('output').innerText(),mid)
         assert.ok(parseInt(mid)>0&&parseInt(mid)<100)
         await page.getByRole('button',{name:'Resume',exact:true}).click()
       }
       await scene.getByText('Replay').waitFor()
       end=await value()
       assert.notEqual(end,before)
       await capture()
     }else{
       const control=scene.locator('input')
       await control.press('PageUp')
       await scene.getByText('10%',{exact:true}).waitFor()
       await scene.locator('.scroll-pane').evaluate(el=>el.scrollTop=330)
       await scene.getByText('55%',{exact:true}).waitFor()
       if(n===6)await page.waitForTimeout(320)
       mid=await value()
       if(!reduced&&[4,11].includes(n))assert.notEqual(mid,before)
       if([4,11,21].includes(n))await capture()
       await control.press('End')
       await scene.locator("output").getByText('100%',{exact:true}).waitFor()
       await page.waitForTimeout(245)
       end=await value()
       if((reduced&&n!==3)||[4,11].includes(n))assert.equal(end,before)
       else assert.notEqual(end,before)
       if(![4,11,21].includes(n))await capture()
     }
     assert.ok(await scene.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
     await page.getByRole('button',{name:'Reset',exact:true}).click()
     await scene.getByText('0%',{exact:true}).first().waitFor()
     assert.equal(await value(),before)
     assert.deepEqual(errors,[])
     cases[id]??={effect}
     cases[id][mode]={before,mid,end}
     console.log(id,mode,'PASS')
   }
 }
 await writeFile(dir+'scroll.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
