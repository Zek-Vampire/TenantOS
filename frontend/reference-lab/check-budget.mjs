import {createServer} from 'vite'
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('.',import.meta.url))
const dir=root+'../../docs/TenantOS-Kit/evidence/'
await mkdir(dir,{recursive:true})
const server=await createServer({root,envFile:false,configFile:false,server:{host:'127.0.0.1',port:4329,strictPort:true,hmr:false}})
let browser
try{
 await server.listen()
 browser=await chromium.launch()
 const page=await browser.newPage({hasTouch:true,viewport:{width:390,height:840}})
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.name))
 page.on('console',m=>{if(m.type()==='error')errors.push('console')})
 await page.route('**/*',r=>r.request().url().includes("tide.webm")?r.fulfill({contentType:"video/webm",body:"invalid"}):new URL(r.request().url()).origin==='http://127.0.0.1:4329'?r.continue():r.abort())

 page.setDefaultTimeout(15000)
 const cdp=await page.context().newCDPSession(page)
 await cdp.send('Emulation.setCPUThrottlingRate',{rate:4})
 await cdp.send('Network.enable')
 await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:50,downloadThroughput:900000,uploadThroughput:500000})
 await cdp.send('Performance.enable')
 await page.goto('http://127.0.0.1:4329/#FA1')
 await page.locator('article form').waitFor()
 const initial=await page.evaluate(()=>{
   const resources=performance.getEntriesByType('resource')
   return {bytes:resources.reduce((n,r)=>n+r.transferSize,0),heavy:resources.filter(r=>/Field.jsx|Heroes.jsx|filters.js/.test(r.name)).map(r=>new URL(r.name).pathname),elapsed:performance.now()}
 })
 await page.evaluate(()=>location.hash='R08-010')
 await page.getByText('Static coastal preview').waitFor()
 await page.locator('article button').tap()
 await page.locator('.hero.on').waitFor()
 await page.evaluate(()=>location.hash='R07-011')
 await page.getByRole('button',{name:'Play',exact:true}).tap()
 await page.waitForFunction(()=>document.querySelector('input[type=range]').value!=='33')
 await page.getByRole('button',{name:'Hold',exact:true}).tap()
 assert.deepEqual(errors,[])
 const metrics=(await cdp.send('Performance.getMetrics')).metrics.filter(m=>['LayoutCount','ScriptDuration','TaskDuration'].includes(m.name))
 const report={initial,metrics,failedMedia:'static fallback operable',throttle:'4x CPU, 50ms, 900000 bytes/s'}
 console.log(report)
 const baseline=process.argv.includes('--baseline')
 if(!baseline)assert.deepEqual(initial.heavy,[])
 await writeFile(dir+(baseline?'budget-before':'budget-after')+'.json',JSON.stringify(report,null,2))
}finally{await browser?.close();await server.close()}
