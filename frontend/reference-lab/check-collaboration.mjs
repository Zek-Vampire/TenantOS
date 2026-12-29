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
 await page.goto('http://127.0.0.1:4341/#FX05-02')
 for(const width of [1280,320]){
   await page.setViewportSize({width,height:900})
   await page.emulateMedia({reducedMotion:width===320?'reduce':'no-preference'})
   for(const id of ["FX05-02","FX05-03","FX05-04","FX05-05","FX05-06"]){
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
       case 'FX05-02':
         await stage.locator('input').fill('ben')
         await press('Add Ben')
         await press('Add Asha')
         await see('2 selected')
         await press('Remove Ben')
         await see('1 selected')
         break
       case 'FX05-03':
         await stage.locator('textarea').fill('   ')
         assert.ok(await stage.getByText('Post comment').isDisabled())
         await stage.locator('textarea').fill('Review <b>access</b>')
         await press('Post comment')
         await see('You · Review <b>access</b>')
         assert.equal(await stage.locator('b').count(),0)
         break
       case 'FX05-04':
         await stage.locator('input').fill('Thanks @co')
         await press('Mention Cora')
         assert.equal(await stage.locator('mark').innerText(),'@Cora')
         break
       case 'FX05-05':
         await stage.locator('input').check()
         await press('Mark Report ready read')
         await see('1 unread')
         await snap()
         await press('Mark Invite accepted read')
         await see('All caught up')
         break
       default:
         for(const state of ['Offline','Away']){
           await stage.locator('select').selectOption(state)
           assert.ok((await stage.locator('output').innerText()).includes(state))
         }
     }
     if(id!=='FX05-05')await snap()
     cases[id]=['','','Search, select two, remove one','Reject whitespace and render escaped comment','Complete partial handle','Unread filtering and zero state','Two textual presence updates'][Number(id.slice(-1))]
     assert.ok(await stage.evaluate(el=>el.scrollWidth<=el.clientWidth),id)

     assert.deepEqual(errors,[])
     console.log(id,width,'PASS')
   }
 }
 await writeFile(dir+'collaboration.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
