import {createServer} from 'vite'
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('.',import.meta.url))
const dir=root+'../../docs/TenantOS-Kit/evidence/'
await mkdir(dir,{recursive:true})
const server=await createServer({root,envFile:false,configFile:false,server:{host:'127.0.0.1',port:4332,strictPort:true,hmr:false}})
let browser
try{
 await server.listen()
 browser=await chromium.launch()
 const page=await browser.newPage()
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.name))
 page.on('console',m=>{if(m.type()==='error')errors.push('console')})
 await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4332'?r.continue():r.abort())

 const result={}
 const button=name=>page.getByRole('button',{name,exact:true})
 const press=name=>button(name).press('Enter')
 const ids=()=>page.locator('article li').evaluateAll(nodes=>nodes.map(n=>Number(n.textContent.split('#').pop())))
 await page.goto('http://127.0.0.1:4332/#F9.2')
 for(const width of [1280,320]){
   await page.setViewportSize({width,height:900})
   await page.emulateMedia({reducedMotion:width===320?'reduce':'no-preference'})
   for(const id of ['F9.2','FX04-07','U13']){
     await page.evaluate(id=>location.hash=id,id)
     await page.locator('header').filter({hasText:id}).waitFor()
     const scene=page.locator('article section')
     const capture=()=>scene.screenshot({path:dir+id+(width===320?'-mobile':'')+'.png'})
     if(id==='F9.2'){
       assert.deepEqual(await ids(),[9,8,7])
       await press('Oldest first')
       await press('Show more')
       assert.deepEqual(await ids(),[1,2,3,4,5,6])
       assert.equal(await scene.locator('time[datetime]').count(),6)
       await capture()
       result[id]='Sorted oldest first and expanded from 3 to 6 dated events.'
     }else if(id==='FX04-07'){
       const select=page.getByLabel('Person')
       await select.press('End')
       await scene.getByText('No activity for this person.').waitFor()
       await select.selectOption('Asha')
       assert.deepEqual(await ids(),[9,6,3])
       await capture()
       result[id]='Empty person selection recovered to three matching Asha events.'
     }else{
       await press('Send update')
       await press('Replay latest')
       await press('Deliver late #2')
       assert.deepEqual(await ids(),[4,3,2,1])
       await page.getByText('Heartbeats 1',{exact:true}).waitFor({timeout:6000})
       const mode=page.getByLabel('Transport')
       await mode.selectOption('Event stream')
       await press('Disconnect')
       await page.getByText(/stale .*attempt 2/).waitFor()
       await page.getByText('Connected',{exact:true}).waitFor()
       await press('Deliver event')
       await page.getByText('Last event ID 5').waitFor()
       await capture()
       await press('Expire session')
       assert.ok(await mode.isDisabled())
       await press('Simulate sign-in')
       await mode.selectOption('Polling')
       await press('Pause')
       await page.waitForTimeout(2150)
       assert.equal((await ids())[0],5)
       await press('Resume')
       await page.waitForFunction(()=>document.querySelector('article li').textContent.endsWith('#6'))
       await press('Disconnect')
       await press('Reconnect now')
       await mode.selectOption('Socket')
       result[id]='Heartbeat, replay, late insert, backoff, event cursor, expiry, paused polling and manual reconnect passed.'
     }
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
     assert.deepEqual(errors,[])
     console.log(id,width,'PASS')
   }
 }
 await writeFile(dir+'feed.json',JSON.stringify(result,null,2))
}finally{await browser?.close();await server.close()}
