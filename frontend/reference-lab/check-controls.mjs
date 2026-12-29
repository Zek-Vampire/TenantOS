import {createServer} from 'vite'
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('.',import.meta.url))
const dir=root+'../../docs/TenantOS-Kit/evidence/'
await mkdir(dir,{recursive:true})
const server=await createServer({root,envFile:false,configFile:false,server:{host:'127.0.0.1',port:4319,strictPort:true,hmr:false}})
let browser
try{
 await server.listen()
 browser=await chromium.launch()
 const page=await browser.newPage()
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.name))
 page.on('console',m=>{if(m.type()==='error')errors.push('console')})
 await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4319'?r.continue():r.abort())
 const cases={}
 const files=['F8.1','F8.2','F8.3','FX02-08','FX09-04']
 const ids=[...files,'F7.2','FX07-06','F7.3','F7.4','F7.1','FX07-01','FX07-02','FX07-07','FX01-02','F3.4','FX01-03','F9.1','FX04-03']
 await page.goto('http://127.0.0.1:4319/#F8.1')
 for(const mode of ['no-preference','reduce']){
  await page.emulateMedia({reducedMotion:mode})
  await page.setViewportSize({width:mode==='reduce'?390:1280,height:900})
  for(const id of ids){
   await page.evaluate(id=>location.hash=id,id)
   await page.locator('header').filter({hasText:' / '+id}).waitFor()
   const article=page.locator('article')
   const press=name=>article.getByRole('button',{name,exact:true}).press('Enter')
   const snap=async()=>{if(mode==='no-preference')await page.screenshot({path:dir+id+'.png'})}
   let result
   if(files.includes(id)){
     const input=article.locator('[type=file]')
     await input.setInputFiles({name:'invalid.txt',mimeType:'text/plain',buffer:Buffer.from('text')})
     await article.getByRole('alert').waitFor()
     await article.getByRole('checkbox').check()
     await input.setInputFiles({name:'sample.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.0')})
     await article.getByText('Failed',{exact:true}).waitFor()
     await press('Retry')
     await press('Cancel')
     await article.getByText('Cancelled').waitFor()
     await article.getByRole('checkbox').uncheck()
     await press('Retry')
     await article.getByText('Done').waitFor()
     await snap()
     await press('Remove sample.pdf')
     const zone=article.locator('.drop')
     await zone.evaluate(el=>{
       const fire=(target,type)=>target.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true}))
       fire(el,'dragenter')
       fire(el.querySelector('input'),'dragenter')
       fire(el.querySelector('input'),'dragleave')
     })
     await article.getByText('Release to add files').waitFor()
     await zone.evaluate(el=>{
       const dataTransfer=new DataTransfer()
       for(const name of ['first.pdf','second.pdf'])dataTransfer.items.add(new File(['%PDF'],name,{type:'application/pdf'}))
       el.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer}))
     })
     assert.equal(await article.locator('progress').count(),2)
     assert.equal(await zone.getAttribute('data-active'),'false')
     if(id==='FX09-04'){
       await article.getByText('Processing',{exact:true}).waitFor()
       assert.equal(await article.getByText('Queued',{exact:true}).count(),1)
     }
     await press('Remove first.pdf')
     await press('Remove second.pdf')
     assert.equal(await article.locator('progress').count(),0)
     result='Rejected invalid type, failed midway, cancelled retry, completed, nested drag highlight, two-file drop and named removal'
   }else if(['F7.2','FX07-06'].includes(id)){
     await press('Actions')
     await page.keyboard.press('End')
     await snap()
     await page.keyboard.press('Escape')
     assert.equal(await page.locator(':focus').innerText(),'Actions')
     await press('Actions')
     await page.keyboard.press('ArrowDown')
     await page.keyboard.press('Enter')
     assert.equal(await article.locator('output').innerText(),'Archive')
     result='Escape restored focus and ArrowDown skipped disabled item'
   }else if(id==='F7.3'){
     await article.getByRole('tab').first().press('ArrowLeft')
     assert.equal(await article.getByRole('tabpanel').innerText(),'Ada invited Dana')
     await snap()
     result='Roving focus wrapped to Activity'
   }else if(['F3.4','FX01-03'].includes(id)){
     const trigger=article.locator('.jump-trigger')
     await trigger.press('Enter')
     await page.keyboard.press('Escape')
     assert.ok(await trigger.evaluate(el=>document.activeElement===el))
     await page.keyboard.press('Control+k')
     const input=article.getByRole('combobox')
     await input.press('ArrowUp')
     assert.equal(await article.getByRole('option',{selected:true}).innerText(),'Billing')
     await snap()
     await input.press('Enter')
     assert.equal(await article.locator('output').innerText(),'Billing')
     await article.getByRole('checkbox').check()
     await trigger.press('Enter')
     await input.fill('Bill')
     await article.getByText(/No matching pages/).waitFor()
     assert.equal(await article.getByRole('option').count(),0)
     await page.keyboard.press('Escape')
     result='Keyboard shortcut, wrap, activation, permission filter, empty result and Escape return'
   }else if(id==='F7.4'){
     await article.locator('summary').press('Enter')
     assert.ok(await article.locator('details').evaluate(el=>el.open))
     await snap()
     result='Expanded monthly billing disclosure'
   }else if(['F9.1','FX04-03'].includes(id)){
     await press('Start Brief')
     await article.getByText('Brief moved to In progress').waitFor()
     await article.getByText('In progress · 1').waitFor()
     await press('Complete Brief')
     await snap()
     await press('Reopen Brief')
     await article.getByText('Review',{exact:false}).first().dragTo(article.locator('section').last())
     await article.getByText('Reopen Review').waitFor()
     result='Three columns, keyboard start, completion and reopen, pointer drag to Done'
   }else{
     const trigger=article.locator('button').first()
     await trigger.press('Enter')
     await page.keyboard.press('Escape')
     assert.ok(await trigger.evaluate(el=>document.activeElement===el))
     await trigger.press('Enter')
     if(await article.locator('input').count())await article.locator('input').fill('Bill')
     await snap()
     const option=article.locator('dialog button').last()
     const value=await option.innerText()
     await option.press('Enter')
     assert.equal(await article.locator('output').innerText(),value)
     result='Modal Escape restored trigger, reopened and selected '+value
   }
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
   await page.getByText('Reset',{exact:true}).press('Enter')
   assert.deepEqual(errors,[])
   cases[id]={result,checks:result+' at 1280 and reduced-motion 390px'}
   console.log(id,mode,result)
  }
 }
 await writeFile(dir+'controls.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
