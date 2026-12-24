import {createServer} from 'vite'
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('.',import.meta.url))
const dir=root+'../../docs/TenantOS-Kit/evidence/'
await mkdir(dir,{recursive:true})
const server=await createServer({root,envFile:false,configFile:false,server:{host:'127.0.0.1',port:4352,strictPort:true,hmr:false}})
let browser
try{
 await server.listen()
 browser=await chromium.launch({args:['--disable-webgl']})
 const page=await browser.newPage({hasTouch:true})
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',e=>{console.log(e.message);errors.push(e.message)})
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,450))})
 await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4352'?r.continue():r.abort())
 const cases={}

 await page.goto('http://127.0.0.1:4352/#R18-010')
 await page.setViewportSize({width:320,height:860})
 for(const [chapter,count] of [[18,10],[19,29],[20,30],[21,17]]){
  for(let i=chapter===18?10:1;i<=count;i++){
   if(chapter===21&&i===11)continue
   const id='R'+chapter+'-'+String(i).padStart(3,'0')
   await page.evaluate(id=>location.hash=id,id)
   await page.locator('header').filter({hasText:id}).waitFor()
   await page.getByText(/WebGL unavailable/).waitFor()
   assert.equal(await page.locator('canvas').count(),0)
   assert.deepEqual(errors,[])
   cases[id]='Static diagram and study label with WebGL disabled'
  }
 }
 await page.evaluate(()=>location.hash='RX1')
 await page.getByText('WebGL unavailable · Portable receiver').waitFor()
 assert.equal(await page.locator('figure svg circle').count(),2)
 await page.getByText('View specifications').tap()
 await page.getByRole('dialog').waitFor()
 await page.keyboard.press('Escape')
 assert.deepEqual(errors,[])
 cases.RX1='Receiver diagram with operable specifications dialog'
 await writeFile(dir+'viewport-fallback.json',JSON.stringify(cases,null,2))
 console.log(Object.keys(cases).length,'fallback checks')
}finally{await browser?.close();await server.close()}
