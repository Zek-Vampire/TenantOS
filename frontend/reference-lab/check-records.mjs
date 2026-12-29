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
 await page.goto('http://127.0.0.1:4341/#FX04-01')
 for(const width of [1280,320]){
   await page.setViewportSize({width,height:900})
   await page.emulateMedia({reducedMotion:width===320?'reduce':'no-preference'})
   for(const id of ["FX04-01","FX04-02","FX04-04","FX04-05","FX04-06","FX04-08"]){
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
       case 'FX04-01':
         await press('Name')
         assert.equal(await stage.locator('td').first().innerText(),'Ben')
         await press('Name')
         assert.equal(await stage.locator('td').first().innerText(),'Ravi')
         break
       case 'FX04-02':
         await press('Add rule')
         await press('Add rule')
         await stage.getByLabel('Rule 2').selectOption('Active')
         await result('Ravi')
         await stage.getByLabel('Match').selectOption('any')
         await result('Mina, Ben, Ravi')
         await press('Remove 1')
         await result('Mina, Ravi')
         break
       case 'FX04-04':
         await stage.locator('summary').nth(1).press('Enter')
         assert.ok((await stage.locator('details[open]').innerText()).includes('Invitation accepted'))
         break
       case 'FX04-05':
         await press('28')
         await result('2026-02-28 · No activity')
         await press('5')
         await result('2026-02-05 · Invitation accepted')
         break
       case 'FX04-06':
         await stage.getByRole('treeitem',{name:'Team'}).press('ArrowRight')
         await page.keyboard.press('ArrowDown')
         await result('Members')
         await page.keyboard.press('End')
         await result('Roles')
         await page.keyboard.press('ArrowLeft')
         await result('Team')
         break
       default:
         await stage.getByLabel('Actor').selectOption('Mina')
         assert.deepEqual(await stage.locator('time').allTextContents(),['2026-02-06','2026-02-02'])
     }
     await snap()
     cases[id]=['','Ascending and descending shared sorter','AND, OR and removal','','Expand middle event','February activity and empty day','Arrow expansion, End and parent','','Filter actor newest first'][Number(id.slice(-1))]
     assert.ok(await stage.evaluate(el=>el.scrollWidth<=el.clientWidth),id)

     assert.deepEqual(errors,[])
     console.log(id,width,'PASS')
   }
 }
 await writeFile(dir+'records.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
