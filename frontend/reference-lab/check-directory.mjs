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
 await page.goto('http://127.0.0.1:4341/#FX01-01')
 for(const width of [1280,320]){
   await page.setViewportSize({width,height:900})
   await page.emulateMedia({reducedMotion:width===320?'reduce':'no-preference'})
   for(const id of ["FX01-01","FX01-04","FX01-05","FX01-06","FX01-07"]){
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
     const result=async value=>assert.equal(await stage.locator('output').innerText(),value)
     switch(id){
       case 'FX01-01':
         await press('Explore workspace')
         await stage.getByText('Invoices').press('Escape')
         assert.equal(await stage.locator('.directory').count(),0)
         await press('Explore workspace')
         await press('Roles')
         await result('Roles')
         await press('Explore workspace')
         cases[id]='Grouped destinations, Escape dismissal and navigation'
         break
       case 'FX01-04':
         await press('Next step')
         await press('Next step')
         await result('Ready for review')
         await press('Back')
         await result('Confirm member access')
         cases[id]='Forward and backward step status'
         break
       case 'FX01-05':
         await press('Next')
         await result('Page 2 of 3')
         await press('3')
         assert.equal(await stage.locator('li').innerText(),'Eli')
         await press('Previous')
         await result('Page 2 of 3')
         cases[id]='Numbered navigation with partial final page'
         break
       case 'FX01-06':
         await press('Home')
         await result('Home')
         await press('Open Team')
         await result('Team')
         assert.equal(await stage.locator('[aria-current]').innerText(),'Team')
         cases[id]='Ancestor and descendant update breadcrumb'
         break
       default:
         await stage.getByLabel('Local search').fill('Sample')
         await stage.locator('select').selectOption('North')
         await result('Atlas · Owner')
         await press('Switch preview')
         await result('North · Viewer')
         assert.equal(await stage.getByLabel('Local search').inputValue(),'')
         cases[id]='Local switch updates role and resets search only after confirmation'
     }
     await snap()
     assert.ok(await stage.evaluate(el=>el.scrollWidth<=el.clientWidth),id)

     assert.deepEqual(errors,[])
     console.log(id,width,'PASS')
   }
 }
 await writeFile(dir+'directory.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
