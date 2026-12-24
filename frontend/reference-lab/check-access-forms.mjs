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
 await page.goto('http://127.0.0.1:4341/#FX02-01')
 for(const width of [1280,320]){
   await page.setViewportSize({width,height:900})
   await page.emulateMedia({reducedMotion:width===320?'reduce':'no-preference'})
   for(const id of ["FX02-01","FX02-02","FX02-03","FX02-04","FX02-05","FX02-06","FX02-07","FX02-09"]){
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
     const output=async s=>assert.equal(await stage.locator('output').innerText(),s)
     const field=name=>stage.getByLabel(name)
     switch(id){
       case 'FX02-01':
         await field('Access level').selectOption('Owner')
         await output('Manage workspace')
         break
       case 'FX02-02':{
         const input=field('Find a role')
         await input.fill('z')
         await output('No matching roles')
         await input.fill('e')
         await input.press('ArrowDown')
         await input.press('Enter')
         await output('Editor')
         break
       }
       case 'FX02-03':
         await field('Contact email').fill('test@ex')
         await press('Use test@example.org')
         await output('test@example.org')
         break
       case 'FX02-04':
         await field('Review date').fill('2024-02-29')
         await output('Thursday, 29 February 2024')
         break
       case 'FX02-05':
         await field('Access begins').fill('2024-02-28')
         await output('No expiry')
         await field('Expires on').fill('2024-01-01')
         await stage.getByRole('alert').waitFor()
         await field('Expires on').fill('2024-03-01')
         await output('3 calendar days')
         break
       case 'FX02-06':
         await field('Invites').check()
         await field('Role changes').check()
         await output('Invites, Role changes')
         break
       case 'FX02-07':
         await field('Daily').check()
         await field('Daily').press('ArrowDown')
         await output('Weekly')
         break
       case 'FX02-09':
         await press('Continue')
         await field('Invite email').fill('test@example.org')
         await press('Continue')
         await field('Access level').selectOption('Editor')
         await press('Back')
         assert.equal(await field('Invite email').inputValue(),'test@example.org')
         await press('Continue')
         await press('Continue')
         await stage.getByText('test@example.org · Editor').waitFor()
         await snap()
         await press('Confirm preview')
         await output('Preview complete. No invite sent.')
     }
     if(id!=='FX02-09')await snap()
     cases[id]=['','Select maps permission','No results, arrow and enter','Complete domain','Leap date','Open end, reversed and inclusive leap day','Simultaneous alerts','Exclusive keyboard frequency','','Required email, Back persistence and review'][Number(id.slice(-1))]
     assert.ok(await stage.evaluate(el=>el.scrollWidth<=el.clientWidth),id)

     assert.deepEqual(errors,[])
     console.log(id,width,'PASS')
   }
 }
 await writeFile(dir+'access-forms.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
