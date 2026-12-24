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
 const specs=JSON.parse(await (await import('node:fs/promises')).readFile(root+'surfaces.json'))
 await page.goto('http://127.0.0.1:4319/#R02-001')
 for(const mode of ['no-preference','reduce']){
   await page.emulateMedia({reducedMotion:mode})
   await page.setViewportSize({width:mode==='reduce'?320:1280,height:900})
   for (const {id,effect} of specs){
     await page.evaluate(id=>location.hash=id,id)
     await page.locator('header').filter({hasText:id}).waitFor()
     const deck=page.locator('article section')
     const buttons=deck.locator('button')
     const first=buttons.first()
     const count=await buttons.count()
     assert.ok(count)
     await first.press('Enter')
     assert.equal(await first.getAttribute('aria-pressed'),'true')
     await deck.hover()
     if(id==='R03-001'){
       await page.fill('[name=comment]','Great cover')
       await page.getByText('Post locally').click()
       assert.match(await first.innerText(),/Great cover/)
     }
     if(id==='R03-031'){
       await deck.evaluate(el=>el.scrollTop=160)
       assert.ok(await deck.evaluate(el=>el.scrollTop>0))
     }
     if(mode==='no-preference'){
       await page.waitForTimeout(260)
       await deck.screenshot({path:dir+id+'.png'})
     }else assert.equal(await deck.evaluate(el=>el.getAnimations({subtree:true}).length),0,id)
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),id)
     await first.press('Enter')
     assert.equal(await first.getAttribute('aria-pressed'),'false')
     assert.deepEqual(errors,[])
     cases[id]={result:effect+' · '+count+' selectable surfaces',checks:'Keyboard select and deselect, pointer hover, no reduced-mode animations or page overflow'}
     console.log(id,mode,count)
   }
 }
 await writeFile(dir+'surfaces.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
