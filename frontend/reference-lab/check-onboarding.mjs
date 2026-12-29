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
 const specs=JSON.parse(await (await import('node:fs/promises')).readFile(root+'onboarding.json'))
 await page.goto('http://127.0.0.1:4347/#R13-001')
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
     const scene=page.locator('.intro-study')
     await scene.waitFor()
     const before=await scene.innerText()
     let evidenceEnd=null
     const see=t=>scene.getByText(t,{exact:true}).waitFor()
     const attach=async()=>scene.locator('input[type=file]').setInputFiles({name:'sample.txt',mimeType:'text/plain',buffer:Buffer.from('sample')})
     if(n===1){
       await scene.getByLabel('Hue').press('End')
       await press('Ocean blue')
       await see('#2755cc')
     }else if([2,3,15,19].includes(n)){
       await press('Validate')
       await scene.getByRole('alert').waitFor()
       if(n===2){
         evidenceEnd=await scene.innerText()
         await snap(scene)
       }
       await scene.getByRole('textbox').fill('Atlas')
       await press('Validate')
       await see('Accepted')
     }else if(n===4){
       await scene.locator('select').selectOption('Owner')
       await scene.locator('progress').waitFor()
       await scene.locator('output').waitFor()
       assert.equal(await scene.locator('output').innerText(),'Owner')
     }else if(n===5){
       await scene.getByRole('switch').press('Space')
       await see('Enabled')
     }else if(n===6||n===7){
       await press(n===6?'Week':'Center')
       assert.equal(await scene.locator('[aria-pressed=true]').innerText(),n===6?'Week':'Center')
     }else if(n===8){
       await attach()
       await see('▤ sample.txt')
     }else if(n===10){
       await scene.locator('button').first().press('Enter')
       await press('Next')
       await snap(scene.locator('dialog'))
       await press('Done')
       await see('Review introduction')
     }else if([9,11,16].includes(n)){
       if(n===9)await scene.locator('select').selectOption('Members')
       if(n===11){
         await press('Configure workspace')
         await press('Continue')
         await see('Name required')
         await scene.locator('input').fill('Atlas')
       }
       await press('Continue')
       if(n===9)await see('Explore Members in your workspace.')
       await press('Previous')
       for(let i=0;i<3;i++)await press('Continue')
       await see('Complete')
     }else if(n===12){
       await press('Add')
       await press('Create list')
       await see('New list')
     }else if(n===14){
       await scene.getByRole('searchbox').fill('edi')
       await see('Editor')
       await press('Clear search')
       await see('Owner, Editor, Viewer')
     }else{
       if(n===17)await press('Ask locally')
       if(n!==18)await attach()
       const field=scene.locator('textarea')
       const height=await css(field,'height')
       await field.fill('Review\nusage\nplease')
       if(n===18)assert.notEqual(await css(field,'height'),height)
       await press('Preview message')
       await scene.locator('progress').waitFor()
       await scene.getByText(/Local preview/).waitFor()
     }
     const end=evidenceEnd??await scene.innerText()
     if(n!==10&&evidenceEnd===null)await snap(scene)

     assert.ok(await scene.evaluate(el=>el.scrollWidth<=el.clientWidth+1),id)
     await press('Reset')
     await scene.waitFor()
     assert.deepEqual(errors,[])
     cases[id]??={effect}
     cases[id][mode]={before,end}
     console.log(id,mode,'PASS')
   }
 }
 await writeFile(dir+'onboarding.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
