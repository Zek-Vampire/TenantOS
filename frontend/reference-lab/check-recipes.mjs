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
 await page.goto('http://127.0.0.1:4341/#F16.1')
 for(const width of [1280,320]){
   await page.setViewportSize({width,height:900})
   await page.emulateMedia({reducedMotion:width===320?'reduce':'no-preference'})
   for(const id of ["F16.1","F16.2","F16.3","F16.4"]){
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
     if(id==='F16.1'){
       const card=stage.locator('.role-card')
       await card.hover()
       await page.waitForTimeout(230)
       assert.equal((await style(card,'transform'))==='none',width===320)
       await card.press('Enter')
       assert.equal(await card.getAttribute('aria-pressed'),'true')
       cases[id]='Hover lift suppressed when reduced, keyboard selects'
     }else if(id==='F16.2'){
       await press('Review access')
       assert.equal(await style(stage.locator('section'),'animationName'),width===320?'none':'role-in')
       cases[id]='Focused panel enters, static in reduced mode'
     }else{
       const surface=stage.locator('.workspace-cover')
       const texture=()=>surface.evaluate(el=>getComputedStyle(el,el.classList.contains('ambient')?null:'::before').backgroundImage)
       assert.ok((await texture()).includes(id==='F16.3'?'radial-gradient':'linear-gradient'))
       await press('Show texture')
       assert.equal(await texture(),'none')
       await press('Show texture')
       cases[id]=id==='F16.3'?'Dual radial lighting toggle':'Masked orthogonal grid toggle'
     }
     await snap()
     assert.ok(await stage.evaluate(el=>el.scrollWidth<=el.clientWidth),id)

     assert.deepEqual(errors,[])
     console.log(id,width,'PASS')
   }
 }
 await writeFile(dir+'recipes.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
