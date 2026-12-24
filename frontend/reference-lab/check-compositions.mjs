import {createServer} from 'vite'
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('.',import.meta.url))
const dir=root+'../../docs/TenantOS-Kit/evidence/'
await mkdir(dir,{recursive:true})
const server=await createServer({root,envFile:false,configFile:false,server:{host:'127.0.0.1',port:4356,strictPort:true,hmr:false}})
let browser
try{
 await server.listen()
 browser=await chromium.launch()
 const page=await browser.newPage({hasTouch:true})
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',e=>{console.log(e.message);errors.push(e.message)})
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,450))})
 await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4356'?r.continue():r.abort())
 const cases={}

 let problem=''
 await page.route('**/guide.txt',async route=>{
  if(problem==='fail')return route.fulfill({status:204})
  if(problem==='slow')await new Promise(r=>setTimeout(r,1000))
  return route.continue().catch(()=>{})
 })
 await page.goto('http://127.0.0.1:4356/#RX1')
 for(const mode of ['no-preference','reduce']){
  const small=mode==='reduce'
  await page.emulateMedia({reducedMotion:mode})
  await page.setViewportSize({width:small?320:1280,height:900})
  for(const id of ['RX1','RX2','RX3','RX4']){
   await page.evaluate(id=>location.hash=id,id)
   await page.locator('header').filter({hasText:id}).waitFor()
   const scene=page.locator('.composition')
   await scene.waitFor()
   const press=name=>scene.getByRole('button',{name,exact:true}).press('Enter')
   let result
   if(id==='RX1'){
    await scene.locator('[data-engine=ready]').waitFor()
    const pane=scene.locator('.cinema')
    await pane.press('End')
    await scene.getByText('Four presets · One dial').waitFor()
    await scene.getByText('View specifications').tap()
    await scene.getByRole('dialog').waitFor()
    await page.keyboard.press('Escape')
    await scene.getByRole('dialog').waitFor({state:'hidden'})
    result='Scroll narrative, 3D renderer, touch CTA and Escape'
   }else if(id==='RX2'){
    await press('Next feature')
    await scene.getByText('Inspect activity').waitFor()
    await scene.getByText('Partner showcase').tap()
    assert.equal(await scene.locator('.moving div').evaluate(el=>getComputedStyle(el).animationName),small?'none':'partner-loop')
    result='Keyboard carousel, touch marquee and static alternative'
   }else if(id==='RX3'){
    await scene.locator('textarea').fill('Review access')
    await scene.locator('[type=file]').setInputFiles({name:'note.txt',mimeType:'text/plain',buffer:Buffer.from('abc')})
    await scene.getByText('Remove note.txt').waitFor()
    problem='slow'
    await press('Read guide')
    await scene.getByText('Cancel read').tap()
    await scene.getByText('Cancelled').waitFor()
    assert.equal(await scene.locator('textarea').inputValue(),'Review access')
    problem='fail'
    await press('Read guide')
    await scene.getByText('Guide unavailable. Retry with the retained draft.').waitFor()
    assert.equal(await scene.locator('textarea').inputValue(),'Review access')
    await scene.getByText('Remove note.txt').waitFor()
    problem=''
    await press('Read guide')
    await scene.getByText('Local guide received').waitFor()
    await scene.getByText(/Review member roles/).waitFor()
    assert.ok(await scene.locator('textarea').evaluate(el=>document.activeElement===el))
    await scene.locator('input[type=checkbox]').uncheck()
    result='Real local response, abort, attachment list, retained draft, retry, focus and announcements'
   }else{
    await press('Tide pools')
    await scene.getByText('Nightfall',{exact:true}).tap()
    assert.ok(await scene.locator('.portfolio-story').evaluate(el=>el.scrollTop>400))
    result='Project navigation by touch and keyboard'
   }
   assert.ok(await scene.evaluate(el=>el.scrollWidth<=el.clientWidth+1),id)
   await scene.screenshot({path:dir+id+(small?'-mobile':'')+'.png'})
   await page.getByRole('button',{name:'Reset',exact:true}).click()
   await scene.waitFor()
   assert.deepEqual(errors,[])
   cases[id]??={}
   cases[id][mode]=result
   console.log(id,mode,result)
  }
 }
 await writeFile(dir+'compositions.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
