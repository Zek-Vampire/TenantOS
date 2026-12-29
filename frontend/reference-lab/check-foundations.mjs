import {createServer} from 'vite'
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('.',import.meta.url))
const dir=root+'../../docs/TenantOS-Kit/evidence/'
await mkdir(dir,{recursive:true})
const server=await createServer({root,envFile:false,configFile:false,server:{host:'127.0.0.1',port:4333,strictPort:true,hmr:false}})
let browser
try{
 await server.listen()
 browser=await chromium.launch()
 const page=await browser.newPage()
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.name))
 page.on('console',m=>{if(m.type()==='error')errors.push('console')})
 await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4333'?r.continue():r.abort())

 const cases={}
 await page.goto('http://127.0.0.1:4333/#F1.1')
 for(const width of [1280,320]){
   await page.setViewportSize({width,height:900})
   await page.emulateMedia({reducedMotion:width===320?'reduce':'no-preference'})
   for(const id of ['F1.1','F1.2','F1.3','F2.1','F2.2']){
     await page.evaluate(id=>location.hash=id,id)
     await page.locator('header').filter({hasText:id}).waitFor()
     const stage=page.locator('.spec')
     await stage.waitFor()
     const style=(locator,key)=>locator.evaluate((el,k)=>getComputedStyle(el)[k],key)
     const before=await style(stage,'backgroundColor')
     await stage.getByText('Switch palette').press('Enter')
     assert.notEqual(await style(stage,'backgroundColor'),before)
     if(id==='F1.1'){
       const fills=await stage.locator('[data-swatch] i').evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el).backgroundColor))
       assert.equal(new Set(fills).size,6)
       cases[id]='Six distinct semantic fills and theme inversion'
     }else if(id==='F1.2'){
       await stage.getByRole('checkbox').press('Space')
       await stage.getByText(/Requests by workspace/).waitFor()
       const sizes=await stage.locator('.card > *').evaluateAll(nodes=>nodes.map(n=>parseFloat(getComputedStyle(n).fontSize)))
       assert.ok(sizes.every((s,i)=>!i||s<sizes[i-1]),sizes.join(','))
       cases[id]='Five descending sizes with long title'
     }else if(id==='F1.3'){
       const card=stage.locator('.card')
       const old=await style(card,'boxShadow')
       await stage.getByText('Raise panel').press('Enter')
       assert.notEqual(await style(card,'boxShadow'),old)
       cases[id]='Raised panel changes shadow while retaining border'
     }else if(id==='F2.1'){
       for(const v of ['primary','secondary','danger','ghost']){
         await stage.getByText(v,{exact:true}).press('Enter')
         assert.equal(await stage.locator('output').innerText(),v+' activated')
       }
       await stage.getByRole('checkbox').press('Space')
       assert.equal(await stage.locator('button:disabled').count(),4)
       await stage.getByRole('checkbox').press('Space')
       cases[id]='Four native actions activated, disabled and enabled'
     }else{
       const classes=new Set()
       for(const label of ['Draft','Active','Invited','Suspended','Review']){
         await stage.locator('select').selectOption({label})
         assert.equal(await stage.locator('.badge').textContent(),label)
         classes.add(await stage.locator('.badge').getAttribute('class'))
       }
       assert.equal(classes.size,5)
       cases[id]='Five text labels matched five tone classes'
     }
     assert.ok(await stage.evaluate(el=>el.scrollWidth<=el.clientWidth),id)
     await stage.screenshot({path:dir+id+(width===320?'-mobile':'')+'.png'})
     assert.deepEqual(errors,[])
     console.log(id,width,'PASS')
   }
 }
 await writeFile(dir+'foundations.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
