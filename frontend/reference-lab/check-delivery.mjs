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
 await page.goto('http://127.0.0.1:4341/#FX03-01')
 for(const width of [1280,320]){
   await page.setViewportSize({width,height:900})
   await page.emulateMedia({reducedMotion:width===320?'reduce':'no-preference'})
   for(const id of ["FX03-01","FX03-02","FX03-03","FX03-04","FX03-05","FX03-06","FX03-07"]){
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
     const see=t=>stage.getByText(t,{exact:true}).waitFor()
     switch(id){
       case 'FX03-01':
         await press('Queue invite')
         await press('Fail delivery')
         await see('Delivery failed')
         await see('Invite queued')
         await snap()
         await stage.locator('.toast__close').first().press('Enter')
         assert.equal(await stage.locator('.toast').count(),1)
         break
       case 'FX03-02':
         await see('Add at least one seat.')
         await stage.locator('input').fill('3')
         await see('3 seats requested')
         break
       case 'FX03-03':
         await press('Dismiss banner')
         assert.equal(await stage.locator('aside').count(),0)
         await press('Show maintenance')
         break
       case 'FX03-04':
         for(let n=1;n<=4;n++){
           await press('Process batch')
           assert.equal(await stage.locator('progress').getAttribute('value'),String(n))
         }
         await see('100% complete')
         break
       case 'FX03-05':
         for(const [name,count] of [['Summary',2],['Members',6],['Chart',5]]){
           await stage.locator('select').selectOption(name)
           assert.equal(await stage.locator('.skeleton-set i').count(),count)
         }
         break
       case 'FX03-06':
         await press('Retry')
         await see('Retry failed. Try again.')
         await snap()
         await press('Retry')
         await see('Invoices restored')
         break
       case 'FX03-07':
         await page.context().setOffline(true)
         await stage.getByText(/Live data may/).waitFor()
         await press('Preview demo')
         await stage.getByText(/uses local data/).waitFor()
         await snap()
         await page.context().setOffline(false)
         await stage.getByText(/uses local data/).waitFor({state:'hidden'})
     }
     if(!['FX03-01','FX03-06','FX03-07'].includes(id))await snap()
     cases[id]=['','Independent producers and dismiss','Correct invalid seat count','Dismiss and restore maintenance','Four measurable batches','Three placeholder geometries','Preserve balance then recover','Browser offline, live and demo warnings, reconnect'][Number(id.slice(-1))]
     assert.ok(await stage.evaluate(el=>el.scrollWidth<=el.clientWidth),id)

     assert.deepEqual(errors,[])
     console.log(id,width,'PASS')
   }
 }
 await writeFile(dir+'delivery.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
