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
 const specs=JSON.parse(await (await import('node:fs/promises')).readFile(root+'widgets.json'))
 await page.goto('http://127.0.0.1:4347/#R16-001')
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
     const scene=page.locator('.widget-study')
     await scene.waitFor()
     const choices=JSON.parse(await (await import('node:fs/promises')).readFile(root+'widgetChecks.json'))
     const [action,expected]=choices[n-1]
     const before=await scene.innerText()
     if(n===22){
       const silent=Buffer.alloc(32044)
       silent.write('RIFF');silent.writeUInt32LE(silent.length-8,4);silent.write('WAVEfmt ',8)
       silent.writeUInt32LE(16,16);silent.writeUInt16LE(1,20);silent.writeUInt16LE(1,22)
       silent.writeUInt32LE(8000,24);silent.writeUInt32LE(16000,28)
       silent.writeUInt16LE(2,32);silent.writeUInt16LE(16,34)
       silent.write('data',36);silent.writeUInt32LE(32000,40)
       await scene.locator('input[type=file]').setInputFiles({name:'silent.wav',mimeType:'audio/wav',buffer:silent})
     }
     if([23,25].includes(n))await scene.locator('input').fill('Read report')
     if([21,52].includes(n))await scene.locator('summary').press('Enter')
     else if([29,43,44].includes(n))await scene.locator('input').first().press('Space')
     else await scene.getByRole('button',{name:action,exact:true}).press('Enter')
     if(n===45)await scene.locator('dialog input').first().press('Space')
     await page.waitForFunction(s=>document.querySelector('.widget-study')?.innerText.includes(s),expected)
     const end=await scene.innerText()
     if([4,5,53,54,55,58,59].includes(n)){
       const track=scene.locator('.going div')
       assert.equal((await css(track,'animationName'))==='none',reduced)
       if(n===58&&!reduced){
         await scene.locator('.ticker').hover()
         assert.equal(await css(track,'animationPlayState'),'paused')
       }
     }
     if(n===2)assert.equal(await scene.locator('.flipped').count(),2)
     if(n===22)assert.ok(await scene.getByText('Stop sample').isVisible())
     await page.waitForTimeout(260)
     await snap(n===45?scene.locator('dialog'):scene)
     if(n===45)await press('Close poll')
     if(n===22)await press('Stop sample')

     assert.ok(await scene.evaluate(el=>el.scrollWidth<=el.clientWidth+1),id)
     await press('Reset')
     await scene.waitFor()
     assert.deepEqual(errors,[])
     cases[id]??={effect}
     cases[id][mode]={before,end}
     console.log(id,mode,'PASS')
   }
 }
 await writeFile(dir+'widgets.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
