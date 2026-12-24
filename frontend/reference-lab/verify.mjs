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
 for(const mode of ['no-preference','reduce']){
  await page.emulateMedia({reducedMotion:mode})
  for(const id of ['FA1','FA2','FA3','FA4','FA5','FA6','F11.1']){
   await page.setViewportSize({width:mode==='reduce'?320:1440,height:960})
   await page.goto('http://127.0.0.1:4319/#'+id)
   const field=s=>page.locator('article '+s)
   const submit=()=>field('[type=submit]').press('Enter')
   const note=field('output')
   await field('form').waitFor()
   if(mode==='reduce')await page.getByText('Dark',{exact:true}).click()
   if(id==='FA5'){
    await field('textarea').fill('Keep me')
    await submit()
    assert.ok(await field('textarea').evaluate(el=>el.readOnly))
    await submit()
    assert.equal(await field('textarea').inputValue(),'Keep me')
   }else if(id==='FA4'){
    await page.getByText('Use backup code').press('Enter')
    await field('input').fill('abcd1234')
    await submit()
   }else{
    await field('[type=email]').fill('visitor@example.test')
    if(id!=='FA3'){
     const pass=field('[name=pass]')
     await pass.fill('example!')
     await page.getByText('Show password').press('Enter')
     assert.equal(await pass.getAttribute('type'),'text')
     await page.getByText('Hide password').press('Enter')
     if(id==='FA2'){
      await field('[name=confirm]').fill('unmatched')
      await submit()
      await field('[role=alert]').waitFor()
      await field('[name=confirm]').fill('example!')
     }
     if(id==='FA6'){
      await field('[name=name]').fill('Local visitor')
      await field('[type=checkbox]').check()
     }
     if(id==='FA1'){
      await pass.fill('invalid')
      await submit()
      await field('[role=alert]').waitFor()
      await pass.fill('example!')
     }
    }
    await submit()
    assert.ok(await field('[type=submit]').isDisabled())
   }
   await page.waitForFunction(()=>document.querySelector('output')?.textContent)
   const result=await note.innerText()
   assert.match(result,/locally|simulated|eligible|restored/)
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
   if(mode==='no-preference')await page.locator('article').screenshot({path:dir+id+'.png'})
   await page.getByText('Reset',{exact:true}).press('Enter')
   assert.equal(await note.textContent(),'')
   assert.deepEqual(errors,[])
   cases[id]={result,checks:'normal desktop and reduced mobile, keyboard submit and reset'}
   console.log(id,mode,'PASS')
  }
 }
 await writeFile(dir+'account.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
