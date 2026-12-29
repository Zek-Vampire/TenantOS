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
 await page.goto('http://127.0.0.1:4341/#FX06-01')
 for(const width of [1280,320]){
   await page.setViewportSize({width,height:900})
   await page.emulateMedia({reducedMotion:width===320?'reduce':'no-preference'})
   for(const id of ["FX06-01","FX06-02","FX06-03","FX06-04","FX06-05","FX06-06"]){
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
       case 'FX06-01':
         await see('390')
         await press('Prior week')
         await see('312')
         break
       case 'FX06-02':
         await stage.locator('summary').first().press('Enter')
         await stage.getByLabel('Usage window').selectOption('week')
         await stage.locator('summary').last().press('Enter')
         assert.equal(await stage.locator('tbody tr').count(),7)
         break
       case 'FX06-03':
         assert.deepEqual(await stage.locator('meter').evaluateAll(ms=>ms.map(m=>m.value)),[312,390])
         await stage.locator('select').selectOption('Peak')
         assert.deepEqual(await stage.locator('meter').evaluateAll(ms=>ms.map(m=>m.value)),[62,76])
         break
       case 'FX06-04':
         await stage.locator('input').fill('2026-03-01')
         await see('0 dates · 0 requests')
         await press('Reset dates')
         await see('14 dates · 702 requests')
         break
       case 'FX06-05':
         await press('Save local view')
         await stage.locator('select').selectOption('14')
         await see('702')
         await press('Restore 7 days')
         await see('390')
         await snap()
         await press('Forget 7 days')
         assert.equal(await stage.getByText('Restore 7 days').count(),0)
         break
       default:
         await press('Pin Billing first')
         assert.equal(await stage.locator('h3').first().innerText(),'Billing')
         await see('Billing first')
     }
     if(id!=='FX06-05')await snap()
     cases[id]=['','Current and prior totals','Expand panel and inspect seven rows','Weekly sum and peaks','Empty range then reset','Save restore and forget window','Pin and verify DOM order'][Number(id.slice(-1))]
     assert.ok(await stage.evaluate(el=>el.scrollWidth<=el.clientWidth),id)

     assert.deepEqual(errors,[])
     console.log(id,width,'PASS')
   }
 }
 await writeFile(dir+'reporting.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
