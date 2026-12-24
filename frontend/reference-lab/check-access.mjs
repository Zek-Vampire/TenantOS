import {createServer} from 'vite'
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('.',import.meta.url))
const dir=root+'../../docs/TenantOS-Kit/evidence/'
await mkdir(dir,{recursive:true})
const server=await createServer({root,envFile:false,configFile:false,server:{host:'127.0.0.1',port:4328,strictPort:true,hmr:false}})
let browser
try{
 await server.listen()
 browser=await chromium.launch()
 const page=await browser.newPage({hasTouch:true,reducedMotion:'reduce'})
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.name))
 page.on('console',m=>{if(m.type()==='error')errors.push('console')})
 await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4328'?r.continue():r.abort())

 const results=[]
 await page.goto('http://127.0.0.1:4328/#F7.1')
 const opener=page.locator('article > button').first()
 const modal=page.getByRole('dialog',{name:'Remove the sample file?'})
 for(const dark of [false,true]){
  if(dark)await page.getByRole('button',{name:'Dark',exact:true}).tap()
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:800})
    await opener.press('Enter')
    await modal.waitFor()
    const cancel=modal.getByRole('button',{name:'Cancel'})
    assert.ok(await cancel.evaluate(b=>b===document.activeElement&&getComputedStyle(b).outlineStyle!=='none'))
    await page.keyboard.press('Tab')
    assert.ok(await modal.getByRole('button',{name:'Remove'}).evaluate(b=>b===document.activeElement))
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Escape')
    assert.ok(await opener.evaluate(b=>b===document.activeElement))
    await opener.tap()
    await cancel.tap()
    assert.equal(await modal.count(),0)
    const stats=await page.evaluate(()=>{
      const buttons=[...document.querySelectorAll('button,input,select,nav a')].filter(b=>b.offsetHeight)
      const min=Math.min(...buttons.flatMap(b=>[b.offsetWidth,b.offsetHeight]))
      const css=getComputedStyle(document.querySelector('article'))
      const lum=c=>c.match(/\d+/g).map(Number).reduce((s,b,i)=>{
        const t=b/255
        return s+[.2126,.7152,.0722][i]*(t<=.04045?t/12.92:((t+.055)/1.055)**2.4)
      },.05)
      const ratio=lum(css.color)/lum(css.backgroundColor)
      return {min,contrast:Math.max(ratio,1/ratio),overflow:document.documentElement.scrollWidth>innerWidth}
    })
    assert.ok(stats.min>=24&&stats.contrast>=4.5&&!stats.overflow,JSON.stringify(stats))
    assert.deepEqual(errors,[])
    results.push({width,dark,...stats})
  }
 }
 await writeFile(dir+'access.json',JSON.stringify(results,null,2))
 console.log(results)
}finally{await browser?.close();await server.close()}
