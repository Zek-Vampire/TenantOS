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
 await page.goto('http://127.0.0.1:4341/#F6.1')
 for(const width of [1280,320]){
   await page.setViewportSize({width,height:900})
   await page.emulateMedia({reducedMotion:width===320?'reduce':'no-preference'})
   for(const id of ["F6.1","F6.2","F6.3","F6.4","F6.5"]){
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

     if(id==='F6.1'){
       await press('Details')
       await stage.getByText(/4 active/).waitFor()
       await snap()
       await press('Hide details')
       assert.equal(await stage.getByText(/4 active/).count(),0)
       cases[id]='Independent card action expanded seat details and collapsed'
     }else if(id==='F6.2'){
       await stage.getByText('12,000').waitFor()
       await press('View May')
       await stage.getByText('10,800').waitFor()
       await stage.getByText('Down 10% from April').waitFor()
       await snap()
       cases[id]='Compared two periods with formatted counts and explicit trend'
     }else if(id==='F6.3'){
       assert.equal(await stage.locator('tbody tr').count(),7)
       await press('Active only')
       assert.equal(await stage.locator('tbody tr').count(),4)
       assert.equal(await stage.getByRole('columnheader').count(),3)
       const scrolling=stage.locator('.scroll-data')
       if(width===320){
         await scrolling.press('ArrowRight')
         await page.waitForTimeout(300)
         assert.ok(await scrolling.evaluate(el=>el.scrollLeft>0))
       }
       await snap()
       cases[id]='Seven rows filtered to four, three column headers and keyboard scroll'
     }else if(id==='F6.4'){
       assert.ok(await stage.getByText('Previous').isDisabled())
       await press('Next')
       await press('Next')
       assert.ok(await stage.getByText('Next').isDisabled())
       await stage.getByText('George').waitFor()
       await snap()
       await press('Previous')
       await stage.getByText('Page 2 of 3').waitFor()
       cases[id]='Both page bounds, last partial page and reverse navigation'
     }else{
       await stage.getByText('2 members').waitFor()
       await press('Remove Active')
       await stage.getByText('3 members').waitFor()
       await snap()
       await press('Clear filters')
       await stage.getByText('7 members').waitFor()
       await press('Apply filters')
       await stage.getByText('2 members').waitFor()
       cases[id]='Removed active only, cleared viewer and restored both filters'
     }     assert.ok(await stage.evaluate(el=>el.scrollWidth<=el.clientWidth),id)

     assert.deepEqual(errors,[])
     console.log(id,width,'PASS')
   }
 }
 await writeFile(dir+'data.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
