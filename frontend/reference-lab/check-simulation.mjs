import {createServer} from 'vite'
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('.',import.meta.url))
const dir=root+'../../docs/TenantOS-Kit/evidence/'
await mkdir(dir,{recursive:true})
const server=await createServer({root,envFile:false,configFile:false,server:{host:'127.0.0.1',port:4355,strictPort:true,hmr:false}})
let browser
try{
 await server.listen()
 browser=await chromium.launch()
 const page=await browser.newPage({hasTouch:true})
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',e=>{console.log(e.message);errors.push(e.message)})
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,450))})
 await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:4355'?r.continue():r.abort())
 const cases={}
 const specs=JSON.parse(await (await import('node:fs/promises')).readFile(root+'simulation.json'))
 // Exercise the visual response independently from decoding the silent PCM fixture.
 await page.addInitScript(()=>{
   const create=AudioContext.prototype.createPanner
   AudioContext.prototype.createPanner=function(){
     window.testPanner=create.call(this)
     return window.testPanner
   }
   for(const method of ['getFloatTimeDomainData','getByteFrequencyData']){
     const original=AnalyserNode.prototype[method]
     AnalyserNode.prototype[method]=function(data){
       original.call(this,data)
       if(window.calibrate)data.fill(method==='getFloatTimeDomainData'?.5:200)
     }
   }
   const original=WebGL2RenderingContext.prototype.drawElements
   WebGL2RenderingContext.prototype.drawElements=function(...args){
     original.apply(this,args)
     if(this.canvas.closest?.('.simulation')&&this.canvas.width===320){
       const pixel=new Uint8Array(4)
       this.readPixels(1,60,1,1,this.RGBA,this.UNSIGNED_BYTE,pixel)
       this.canvas.dataset.green=pixel[1]
     }
   }
 })
 await page.goto('http://127.0.0.1:4355/#R21-001')
 for(const mode of ['no-preference','reduce']){
   await page.emulateMedia({reducedMotion:mode})
   await page.setViewportSize({width:mode==='reduce'?320:1280,height:900})
   for (const {id,effect} of specs){
     await page.evaluate(id=>location.hash=id,id)
     await page.locator('header').filter({hasText:id}).waitFor()



     const n=Number(id.slice(-3)),reduced=mode==='reduce'
     const snap=el=>el.screenshot({path:dir+id+(reduced?'-mobile':'')+'.png'})
     const press=name=>page.getByRole('button',{name,exact:true}).press('Enter')
     const css=(el,k)=>el.evaluate((e,key)=>getComputedStyle(e)[key],k)

     const scene=page.locator('.simulation')
     await scene.waitFor({timeout:12000})
     const canvas=scene.locator('canvas')
     let before,end
     if(n===11||n>=18){
       const silent=Buffer.alloc(32044)
       silent.write('RIFF');silent.writeUInt32LE(silent.length-8,4);silent.write('WAVEfmt ',8)
       silent.writeUInt32LE(16,16);silent.writeUInt16LE(1,20);silent.writeUInt16LE(1,22)
       silent.writeUInt32LE(8000,24);silent.writeUInt32LE(16000,28)
       silent.writeUInt16LE(2,32);silent.writeUInt16LE(16,34)
       silent.write('data',36);silent.writeUInt32LE(32000,40)
       await scene.locator('input[type=file]').setInputFiles({name:'silent.wav',mimeType:'audio/wav',buffer:silent})
       before=await scene.locator('output').innerText()
       if([18,20,21].includes(n))await scene.locator('[type=range]').first().press('ArrowRight')
       await page.evaluate(()=>window.calibrate=false)
       await press('Play local audio')
       await page.waitForFunction(()=>Number(document.querySelector('.simulation canvas')?.dataset.frames)>=2)
       end=await canvas.evaluate(el=>({...el.dataset}))
       if(n===18){
         await scene.getByRole('slider',{name:/Source orientation/}).fill('90')
         end.direction=await page.evaluate(()=>[testPanner.orientationX.value,testPanner.orientationZ.value])
         assert.ok(end.direction[0]>.99&&Math.abs(end.direction[1])<.001)
       }
       if(n===11)assert.equal(end.pipeline,'GPU DFT')
       const green=el=>el.dataset.green!==undefined?Number(el.dataset.green):el.getContext('2d').getImageData(1,60,1,1).data[1]
       end.baseline=await canvas.evaluate(green)
       await page.evaluate(()=>window.calibrate=true)
       await page.waitForFunction(before=>Number(document.querySelector('.simulation canvas')?.dataset.frames)>before,await canvas.evaluate(el=>Number(el.dataset.frames)))
       end.calibration=await canvas.evaluate(green)
       assert.ok(end.calibration>end.baseline+60,id+' calibration '+JSON.stringify(end))
       await snap(scene)
       await scene.getByText('Stop audio').tap()
       await scene.getByText('Stopped').waitFor()
     }else{
       await scene.locator('[data-engine=ready]').waitFor({timeout:15000}).catch(e=>{console.log(errors);throw e})
       const pixels=()=>canvas.evaluate(el=>el.toDataURL())
       const initial=await pixels()
       before=await canvas.evaluate(el=>({...el.dataset}))
       if(n===17)await scene.getByRole('slider').fill('30')
       await press('Advance frame')
       assert.ok(await pixels()!==initial,id+' first step')
       await scene.getByText('Advance frame').tap()
       end=await canvas.evaluate(el=>({...el.dataset}))
       if(n>=4&&n<=10)assert.equal(end.steps,'16')
       if(n===17)assert.ok(Math.abs(Number(end.steering)-Math.PI/6)<.001)
       if(n>=14)assert.notEqual(before.body,end.body)
       assert.equal(end.frame,'0.2')
       await snap(scene)
     }
     assert.ok(await scene.evaluate(el=>el.scrollWidth<=el.clientWidth+1),id)
     await press('Reset')
     await scene.waitFor()
     assert.deepEqual(errors,[])
     cases[id]??={effect}
     cases[id][mode]={before,end}
     console.log(id,mode,'PASS')
   }
 }
 await writeFile(dir+'simulation.json',JSON.stringify(cases,null,2))
}finally{await browser?.close();await server.close()}
