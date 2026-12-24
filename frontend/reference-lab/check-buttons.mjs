import {createServer} from 'vite'
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('.',import.meta.url))
const specs=JSON.parse(await readFile(root+'buttons.json'))
const dir=root+'../../docs/TenantOS-Kit/evidence/'
await mkdir(dir,{recursive:true})
const server=await createServer({root,envFile:false,configFile:false,server:{host:'127.0.0.1',port:4319,strictPort:true,hmr:false}})
let browser
try{
 await server.listen()
 browser=await chromium.launch()
 const page=await browser.newPage()
 page.setDefaultTimeout(4000)
 const errors=[]
 await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.sampleCopy=text}}}))
 page.on('pageerror',e=>errors.push(e.name))
 page.on('console',m=>{if(m.type()==='error')errors.push('console')})
 const cases={}
 await page.goto('http://127.0.0.1:4319/#R01-001')
 for(const mode of ['no-preference','reduce']){
  await page.emulateMedia({reducedMotion:mode})
  await page.setViewportSize({width:mode==='reduce'?320:1280,height:900})
  for(const [index,spec] of specs.entries()){
   const n=index+1,id='R01-'+String(n).padStart(3,'0')
   await page.evaluate(id=>location.hash=id,id)
   const el=page.locator('.b'+n)
   await el.waitFor()
   await el.scrollIntoViewIfNeeded()
   const rect=await el.boundingBox()
   const x=rect.x+30,y=rect.y+rect.height/2
   await page.mouse.move(x,y)
   if(n===11){
     await page.mouse.down()
     await page.mouse.move(x+80,y,{steps:5})
     await page.mouse.up()
     assert.match(await page.locator('output').innerText(),/activated/)
   }
   await el.press('Enter')
   if(n===10)await page.getByText('Saving…').waitFor()
   if([7,29,32].includes(n))await el.locator('em').waitFor({state:'attached'})
   if(mode==='no-preference'){
     await page.waitForTimeout(spec.duration/3)
     await page.locator('.pad').screenshot({path:dir+id+'.png'})
   }else assert.equal(await el.evaluate(e=>e.getAnimations({subtree:true}).length),0,id)
   await page.waitForFunction(()=>!/^(Ready|Studio sample|Saving…)$/.test(document.querySelector('output').textContent))
   const result=await page.locator('output').innerText()
   if(n===22)assert.equal(await page.evaluate(()=>window.sampleCopy),'Studio sample')
   if(n===10)assert.equal(result,'Saved')
   if(n===4||n===12)assert.equal(await el.getAttribute('aria-pressed'),'true')
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
   await page.getByText('Reset',{exact:true}).press('Enter')
   assert.deepEqual(errors,[])
   cases[id]={result,checks:spec.effect+' · pointer positioning, Enter, output, reset and reduced-motion animation count'}
   console.log(id,mode,result)
  }
 }
 await writeFile(dir+'buttons.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
