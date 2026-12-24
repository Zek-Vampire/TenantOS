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
 await page.goto('http://127.0.0.1:4341/#FX07-03')
 for(const width of [1280,320]){
   await page.setViewportSize({width,height:900})
   await page.emulateMedia({reducedMotion:width===320?'reduce':'no-preference'})
   for(const id of ["FX07-03","FX07-04","FX07-05"]){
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
     const focused=el=>el.evaluate(e=>e.getRootNode().activeElement===e)
     if(id==='FX07-03'){
       await press('Plan details')
       const popup=stage.getByRole('dialog')
       await popup.waitFor()
       assert.ok(await focused(stage.getByText('Close details')))
       await popup.screenshot({path:dir+id+(width===320?'-mobile':'')+'.png'})
       await press('Close details')
       assert.ok(await focused(stage.getByText('Plan details')))
       await press('Plan details')
       await page.keyboard.press('Escape')
       await popup.waitFor({state:'hidden'})
       cases[id]='Native popover open, close, focus return and Escape'
     }else if(id==='FX07-04'){
       const tip=stage.getByRole('tooltip')
       await stage.getByText('About pending seats').focus()
       await tip.waitFor()
       await snap()
       await page.keyboard.press('Escape')
       await tip.waitFor({state:'hidden'})
       await stage.getByText('About pending seats').hover()
       await tip.waitFor()
       cases[id]='Focus, Escape and pointer hover'
     }else{
       const trigger=stage.getByText('Report actions',{exact:true})
       await trigger.click({button:'right'})
       await stage.getByRole('menu').waitFor()
       await page.keyboard.press('Escape')
       assert.ok(await focused(trigger))
       await trigger.press('Shift+F10')
       await page.keyboard.press('ArrowDown')
       await snap()
       await page.keyboard.press('Enter')
       await stage.getByText('Archive selected').waitFor()
       assert.ok(await focused(trigger))
       cases[id]='Right-click, Shift F10, arrows, action and focus return'
     }
     assert.ok(await stage.evaluate(el=>el.scrollWidth<=el.clientWidth),id)

     assert.deepEqual(errors,[])
     console.log(id,width,'PASS')
   }
 }
 await writeFile(dir+'overlays.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
