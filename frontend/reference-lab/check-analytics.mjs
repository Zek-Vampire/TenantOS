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
 await page.goto('http://127.0.0.1:4341/#F10.1')
 for(const width of [1280,320]){
   await page.setViewportSize({width,height:900})
   await page.emulateMedia({reducedMotion:width===320?'reduce':'no-preference'})
   for(const id of ["F10.1","F10.2","F10.3"]){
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

     if(id==='F10.1'){
       const state=stage.getByLabel('Panel state')
       await state.selectOption('loading')
       await stage.locator('[aria-busy=true]').waitFor()
       await state.selectOption('empty')
       await stage.getByText(/No daily usage/).waitFor()
       await state.selectOption('error')
       await press('Try again')
       await stage.getByLabel('Usage window').selectOption('week')
       await stage.locator('summary').press('Enter')
       assert.equal(await stage.locator('tbody tr').count(),7)
       cases[id]='Loading, empty, failure, retry, seven plotted readings and data rows'
     }else if(id==='F10.2'){
       for(const days of [7,30,90]){
         await press(days+' days')
         assert.ok((await stage.locator('output').innerText()).startsWith(days+' days'))
       }
       await stage.getByLabel('End',{exact:true}).fill('2025-12-30')
       await stage.getByRole('alert').waitFor()
       await stage.getByLabel('End',{exact:true}).fill('2026-01-02')
       assert.ok((await stage.locator('output').innerText()).startsWith('2 days'))
       cases[id]='Three presets, reversed dates rejected and inclusive two-day count'
     }else{
       await press('Show earlier')
       await stage.getByText('New billing period started').waitFor()
       assert.equal(await stage.locator('.report-grid').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),width===320?1:4)
       cases[id]='Metric-first grid, responsive chart and expanded activity'
     }
     await snap()
     assert.ok(await stage.evaluate(el=>el.scrollWidth<=el.clientWidth),id)

     assert.deepEqual(errors,[])
     console.log(id,width,'PASS')
   }
 }
 await writeFile(dir+'analytics.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
