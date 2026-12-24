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
 await page.goto('http://127.0.0.1:4341/#F9.3')
 for(const width of [1280,320]){
   await page.setViewportSize({width,height:900})
   await page.emulateMedia({reducedMotion:width===320?'reduce':'no-preference'})
   for(const id of ["F9.3","FX05-01"]){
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

     await press('Show 2 more')
     assert.equal(await stage.locator('.user-avatar').count(),4)
     assert.ok(await stage.locator('img').evaluate(el=>el.naturalWidth>0))
     if(id==='F9.3'){
       assert.equal(await stage.getByRole('img').count(),4)
       await stage.getByRole('img',{name:'Chidi Okafor'}).waitFor()
     }else{
       assert.equal(await stage.getByRole('img').count(),0)
       await stage.getByText(/Asha Rao, Ben Ward, Chidi Okafor, Dana Lee/).waitFor()
     }
     await snap()
     await press('Show fewer')
     assert.equal(await stage.locator('.user-avatar').count(),2)
     cases[id]=id==='F9.3'?'Expanded named portraits and initials':'Decorative stack and equivalent team summary expanded'
     assert.ok(await stage.evaluate(el=>el.scrollWidth<=el.clientWidth),id)

     assert.deepEqual(errors,[])
     console.log(id,width,'PASS')
   }
 }
 await writeFile(dir+'avatars.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
