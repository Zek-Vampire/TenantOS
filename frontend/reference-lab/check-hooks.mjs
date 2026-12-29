import {createServer} from 'vite'
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('.',import.meta.url))
const dir=root+'../../docs/TenantOS-Kit/evidence/'
await mkdir(dir,{recursive:true})
const server=await createServer({root,envFile:false,configFile:false,server:{host:'127.0.0.1',port:4341,strictPort:true,hmr:false}})
let browser
try{
 await server.listen()
 browser=await chromium.launch()
 const page=await browser.newPage()
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.name))
 page.on('console',m=>{if(m.type()==='error')errors.push('console')})
 await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4341'?r.continue():r.abort())

 const cases={}
 await page.goto('http://127.0.0.1:4341/#F15.1')
 for(const width of [1280,320]){
   await page.setViewportSize({width,height:900})
   await page.emulateMedia({reducedMotion:width===320?'reduce':'no-preference'})
   for(const id of ["F15.1","F15.2"]){
     await page.evaluate(id=>location.hash=id,id)
     await page.locator('header').filter({hasText:id}).waitFor()
     const stage=page.locator('.spec')
     await stage.waitFor()
     const style=(locator,key)=>locator.evaluate((el,k)=>getComputedStyle(el)[k],key)
     const before=await style(stage,'backgroundColor')
     await stage.getByText('Switch palette').press('Enter')
     assert.notEqual(await style(stage,'backgroundColor'),before)

     const press=name=>stage.getByRole('button',{name,exact:true}).press('Enter')
     const snap=()=>stage.screenshot({path:dir+id+(width===320?'-mobile':'')+'.png'})
     if(id==='F15.1'){
       const field=stage.getByLabel('Filter roles')
       await field.fill('Owner')
       await field.fill('View')
       await stage.getByText('Owner, Member, Viewer',{exact:true}).waitFor()
       await stage.getByText('Viewer',{exact:true}).waitFor()
       await snap()
       await field.fill('')
       assert.equal(await stage.locator('output').innerText(),'Owner, Member, Viewer')
       cases[id]='Rapid input settles on final role. Clear restores all immediately.'
     }else{
       for(const w of [960,961,width]){
         await page.setViewportSize({width:w,height:900})
         await stage.getByText(w>960?'Inline actions':'Compact menu').waitFor()
         assert.equal(await stage.locator('ul').count(),w>960?1:0)
       }
       if(width===320)await press('Actions')
       await stage.getByText('Review permissions').waitFor()
       await snap()
       cases[id]='Live 960/961 switch, disclosure and keyboard access'
     }
     assert.ok(await stage.evaluate(el=>el.scrollWidth<=el.clientWidth),id)

     assert.deepEqual(errors,[])
     console.log(id,width,'PASS')
   }
 }
 await writeFile(dir+'hooks.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
