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
 await page.goto('http://127.0.0.1:4341/#F5.1')
 for(const width of [1280,320]){
   await page.setViewportSize({width,height:900})
   await page.emulateMedia({reducedMotion:width===320?'reduce':'no-preference'})
   for(const id of ["F5.1","F5.2","F5.3","F5.4","F5.5","F5.6"]){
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

     if(id==='F5.1'){
       const field=stage.getByLabel('Workspace name')
       await press('Check name')
       assert.equal(await field.getAttribute('aria-invalid'),'true')
       await stage.getByText('Enter a name').waitFor()
       await snap()
       await field.fill('Asha')
       await press('Check name')
       await stage.getByText('Name accepted').waitFor()
       cases[id]='Linked invalid and hint states, corrected and submitted'
     }else if(id==='F5.2'){
       const field=stage.getByRole('searchbox')
       await field.fill('   wrong  ')
       await field.press('Enter')
       await stage.getByText('No results').waitFor()
       await field.fill(' Martin ')
       await press('Search')
       assert.equal(await stage.locator('output').innerText(),'Martin')
       await snap()
       await press('Clear')
       assert.equal(await field.inputValue(),'')
       assert.ok(await field.evaluate(el=>el===el.getRootNode().activeElement))
       cases[id]='Trim, no results, match and focus return'
     }else if(id==='F5.3'){
       const colors=new Set()
       for(const tone of ['info','warning','success','error']){
         await stage.locator('select').selectOption(tone)
         colors.add(await style(stage.getByRole(tone==='error'?'alert':'status'),'backgroundColor'))
       }
       assert.equal(colors.size,4)
       await snap()
       cases[id]='Four semantic fills with assertive error only'
     }else if(id==='F5.4'){
       await press('Save review')
       const close=stage.getByRole('button',{name:'Dismiss notification'})
       await close.focus()
       await snap()
       await page.waitForTimeout(4100)
       assert.ok(await close.isVisible())
       await close.press('Enter')
       assert.equal(await close.count(),0)
       cases[id]='Focused toast outlasted four seconds, dismissed with Enter'
     }else if(id==='F5.5'){
       await stage.locator('[aria-busy=true]').waitFor()
       await snap()
       await press('Simulate error')
       await stage.getByRole('alert').waitFor()
       await press('Try again')
       await stage.locator('[aria-busy=true]').waitFor()
       await press('Finish loading')
       await stage.getByText('Requests this week').waitFor()
       cases[id]='Skeleton, error, retry and report success'
     }else{
       await stage.getByText('No roles yet').waitFor()
       await snap()
       await press('Add reviewer')
       await stage.getByText('Reviewer · Read only').waitFor()
       cases[id]='Empty description and action created first role locally'
     }
     assert.ok(await stage.evaluate(el=>el.scrollWidth<=el.clientWidth),id)

     assert.deepEqual(errors,[])
     console.log(id,width,'PASS')
   }
 }
 await writeFile(dir+'feedback.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
