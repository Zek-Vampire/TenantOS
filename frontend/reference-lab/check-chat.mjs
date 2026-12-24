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
 const specs=JSON.parse(await (await import('node:fs/promises')).readFile(root+'chat.json'))
 await page.goto('http://127.0.0.1:4347/#R17-001')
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
     const scene=page.locator('.chat-study')
     await scene.waitFor()
     const before=await scene.innerText()
     const field=scene.locator('input').first()
     const see=t=>scene.getByText(t,{exact:true}).waitFor()
     if(n<3){
       await scene.locator('textarea').fill('Summarize roles')
       await press('Save locally')
       await press(n===1?'Browse prompts':'Browse instructions')
       await field.fill('roles')
       if(n===1){
         await press('Summarize roles')
         assert.equal(await scene.locator('textarea').inputValue(),'Summarize roles')
       }else{
         await scene.locator('[type=checkbox]').press('Space')
         await press('Close list')
         assert.equal(await scene.locator('output').innerText(),'Summarize roles')
       }
     }else if(n===3){
       if(!reduced){
         const image=()=>scene.locator('canvas').evaluate(c=>c.toDataURL())
         const first=await image()
         await press('Start warp')
         await page.waitForTimeout(280)
         assert.notEqual((await image())===first,true)
         await press('Stop warp')
       }else await see('Static avatar')
     }else if(n===4){
       await press('Apply suggestion')
       await see('Title required')
       await field.fill('  Access  ')
       await press('Apply suggestion')
       await see('Saved locally · Access')
     }else if(n===5){
       await field.fill('Review')
       await see('Review')
     }else if(n===6){
       await scene.locator('select').selectOption('pnpm')
       await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async t=>{window.command=t}}}))
       await press('Copy command')
       assert.equal(await page.evaluate(()=>window.command),'pnpm build')
     }else if(n===7){
       await field.fill('atlas')
       await press('Uppercase')
       assert.ok((await scene.locator('pre').innerText()).includes('ATLAS'))
     }else if(n<=9){
       await field.fill('Review team')
       await press('Post locally')
       await see('Review team')
       if(n===8)assert.ok(await scene.locator('.transcript').evaluate(el=>el.scrollTop>0&&el.scrollHeight-el.scrollTop-el.clientHeight<4))
     }else if(n===10){
       await field.setInputFiles({name:'draft.txt',mimeType:'text/plain',buffer:Buffer.from('Local bytes')})
       await see('Read 11 bytes')
       await see('Local bytes')
     }else if(n===11){
       await press('Helpful')
       await see('1 reaction')
     }else{
       await scene.locator('textarea').fill('Review team')
       await press('Analyze locally')
       await see('2 words · 11 characters')
     }
     await page.waitForTimeout(240)
     const end=await scene.innerText()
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
 await writeFile(dir+'chat.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
