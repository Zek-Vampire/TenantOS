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
 await page.goto('http://127.0.0.1:4341/#FX10-01')
 for(const width of [1280,320]){
   await page.setViewportSize({width,height:900})
   await page.emulateMedia({reducedMotion:width===320?'reduce':'no-preference'})
   for(const id of ["FX10-01","FX10-02","FX10-03","FX10-04","FX10-05","FX10-06","FX10-07"]){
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
     const n=Number(id.slice(-1))
     if(n<5){
       const surface=stage.locator('.sample-surface')
       const read=()=>n===3?stage.locator('canvas').evaluate(c=>c.toDataURL()):n===4?style(surface.locator('strong'),'backdropFilter'):style(surface,'backgroundImage')
       const before=await read()
       if(n===1)assert.ok(before.includes('radial-gradient'))
       if(n===2)assert.ok(before.includes('repeating-linear-gradient'))
       if(n===4)assert.equal(before,'blur(12px)')
       await press('Apply effect')
       assert.notEqual(await read(),before)
       await press('Apply effect')
     }else if(n<7){
       const target=stage.locator(n===5?'.far-layer':'.report-reveal')
       const read=()=>style(target,n===5?'transform':'opacity')
       const before=await read()
       await stage.locator('.effect-scroll').evaluate(el=>el.scrollTop=el.scrollHeight)
       await page.waitForTimeout(340)
       assert.equal((await read())===before,width===320)
       if(n===6)assert.equal(await read(),'1')
     }else{
       await press('Open billing')
       await stage.getByText('Billing',{exact:true}).waitFor()
       assert.equal(await style(stage.locator('section'),'animationName'),width===320?'none':'workspace-enter')
     }
     if(width===320&&n===5)await stage.locator('.effect-scroll').evaluate(el=>el.scrollTop=0)
     await snap()
     cases[id]=['','Overlapping radial fields','Two diagonal repeats','Seeded grain pixels','Backdrop blur toggle','Scroll-linked depth','Threshold opacity reveal','Keyed panel transition'][n]
     assert.ok(await stage.evaluate(el=>el.scrollWidth<=el.clientWidth),id)

     assert.deepEqual(errors,[])
     console.log(id,width,'PASS')
   }
 }
 await writeFile(dir+'textures.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
