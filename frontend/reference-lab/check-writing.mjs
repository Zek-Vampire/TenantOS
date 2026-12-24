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
 await page.goto('http://127.0.0.1:4341/#FX08-01')
 for(const width of [1280,320]){
   await page.setViewportSize({width,height:900})
   await page.emulateMedia({reducedMotion:width===320?'reduce':'no-preference'})
   for(const id of ["FX08-01","FX08-02","FX08-03","FX08-04","FX08-05"]){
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
     switch(id){
       case 'FX08-01':
         for(const [name,tag] of [['Bold','strong'],['Italic','em']]){
           await stage.locator('textarea').fill(name)
           await stage.locator('textarea').selectText()
           await press(name)
           assert.equal((await stage.locator('article '+tag).innerText()).trim(),name)
         }
         await snap()
         await press('Undo')
         assert.equal(await stage.locator('article em').count(),0)
         break
       case 'FX08-02':
         await press('Wrap lines')
         assert.equal(await style(stage.locator('pre'),'whiteSpace'),'pre-wrap')
         break
       case 'FX08-03':
         await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.sample=text}}}))
         await press('Copy sample ID')
         assert.equal(await page.evaluate(()=>window.sample),'workspace-demo-42')
         await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:undefined}))
         await press('Copy sample ID')
         await stage.getByText(/copy manually/).waitFor()
         break
       case 'FX08-04':
         await stage.locator('textarea').fill('# Report\n- Review\n<img src=x>')
         assert.equal(await stage.locator('article h2').innerText(),'Report')
         assert.equal(await stage.locator('article li').innerText(),'Review')
         assert.equal(await stage.locator('article img').count(),0)
         break
       default:
         const size=await style(stage.locator('article'),'fontSize')
         await press('Next page')
         await press('Enlarge text')
         assert.notEqual(await style(stage.locator('article'),'fontSize'),size)
         await stage.getByText('Findings').waitFor()
     }
     if(id!=='FX08-01')await snap()
     cases[id]=['','Selection formatting and undo','Code wrapping','Mock clipboard success and unavailable fallback','Safe heading, list and literal markup','Second page and zoom'][Number(id.slice(-1))]
     assert.ok(await stage.evaluate(el=>el.scrollWidth<=el.clientWidth),id)

     assert.deepEqual(errors,[])
     console.log(id,width,'PASS')
   }
 }
 await writeFile(dir+'writing.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
