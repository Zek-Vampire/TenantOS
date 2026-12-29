import {createServer} from 'vite'
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('.',import.meta.url))
const dir=root+'../../docs/TenantOS-Kit/evidence/'
await mkdir(dir,{recursive:true})
const server=await createServer({root,envFile:false,configFile:false,server:{host:'127.0.0.1',port:4334,strictPort:true,hmr:false}})
let browser
try{
 await server.listen()
 browser=await chromium.launch()
 const page=await browser.newPage()
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.name))
 page.on('console',m=>{if(m.type()==='error')errors.push('console')})
 await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4334'?r.continue():r.abort())

 const cases={}
 await page.goto('http://127.0.0.1:4334/#F3.1')
 for(const width of [1280,320]){
   await page.setViewportSize({width,height:900})
   await page.emulateMedia({reducedMotion:width===320?'reduce':'no-preference'})
   for(const id of ['F3.1','F3.2','F3.3','F4.1','F4.2','F4.3']){
     await page.evaluate(id=>location.hash=id,id)
     await page.locator('header').filter({hasText:id}).waitFor()

     const stage=page.locator('.layout')
     const btn=name=>stage.getByRole('button',{name,exact:true})
     const press=name=>btn(name).press('Enter')
     await stage.waitFor()
     if(id==='F3.3'){
       await press('Workspace')
       assert.equal(await stage.locator('[aria-current]').innerText(),'Workspace')
       await press('Open Roles')
       await press('Open Reviewer')
       assert.equal(await stage.locator('li').count(),3)
       cases[id]='Returned to ancestor, navigated to leaf with non-link current item'
     }else if(id==='F4.2'){
       await press('Review permissions')
       await stage.getByRole('status').waitFor()
       assert.equal(await stage.locator('.ledger').getAttribute('aria-hidden'),'true')
       cases[id]='Review CTA exposed role comparison and updated artwork'
     }else if(id==='F4.3'){
       await press('View week')
       assert.equal(await stage.locator('b').innerText(),'14,600')
       const columns=await stage.evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length)
       assert.equal(columns,width===320?1:4)
       cases[id]='Week totals updated with grid spanning four to one column'
     }else{
       if(width===320){
         await press('Menu')
         await page.keyboard.press('Escape')
         assert.ok(await btn('Menu').evaluate(el=>el===document.activeElement))
         await press('Menu')
       }else if(id==='F3.2'){
         await press('Collapse rail')
         await btn('Expand rail').waitFor()
         assert.ok(await btn('Users').locator('span').isHidden())
       }
       await press('Users')
       assert.equal(await stage.locator('h2').innerText(),'Users')
       assert.ok(await stage.locator('h2').evaluate(el=>el===document.activeElement))
       if(id==='F4.1'){
         await press('Simulate failure')
         await stage.getByRole('alert').waitFor()
         await press('Retry')
         await stage.getByText('Preview · Users').waitFor()
         cases[id]='Responsive shell retained navigation and recovered the failed page'
       }else{
         await stage.getByRole('checkbox').press('Space')
         if(width===320)await press('Menu')
         assert.equal(await btn('Billing').count(),0)
         assert.equal(await btn('Users').getAttribute('aria-current'),'page')
         if(width===320)await page.keyboard.press('Escape')
         cases[id]=(id==='F3.2'?'Collapsible rail':'Top navigation')+' selected users and restricted viewer destinations'
       }
     }
     assert.ok(await stage.evaluate(el=>el.scrollWidth<=el.clientWidth),id)
     await stage.screenshot({path:dir+id+(width===320?'-mobile':'')+'.png'})
     assert.deepEqual(errors,[])
     console.log(id,width,'PASS')
   }
 }
 await writeFile(dir+'layouts.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
