// Generate an original silent synthetic landscape for the video mask.
import {chromium} from 'playwright'
import {writeFile} from 'node:fs/promises'
const browser=await chromium.launch()
try{
 const page=await browser.newPage()
 const bytes=await page.evaluate(async()=>{
   const canvas=document.createElement('canvas')
   canvas.width=480
   canvas.height=160
   const ctx=canvas.getContext('2d')
   const stream=canvas.captureStream(30)
   const rec=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8'})
   const chunks=[]
   rec.ondataavailable=e=>chunks.push(e.data)
   const done=new Promise(resolve=>rec.onstop=resolve)
   rec.start()
   for(let i=0;i<=42;i++){
     ctx.fillStyle='#8c335a'
     ctx.fillRect(0,0,480,160)
     for(let j=0;j<4;j++){
       ctx.fillStyle=['#ed9755','#196b89','#134164','#147265'][j]
       ctx.beginPath()
       ctx.moveTo(0,160)
       for(let x=0;x<=480;x++)ctx.lineTo(x,32+j*34+20*Math.sin(x/42+i/7+j))
       ctx.lineTo(480,160)
       ctx.fill()
     }
     await new Promise(resolve=>setTimeout(resolve,34))
   }
   rec.stop()
   await done
   stream.getTracks().forEach(track=>track.stop())
   return [...new Uint8Array(await new Blob(chunks).arrayBuffer())]
 })
 await writeFile(new URL('tide.webm',import.meta.url),Buffer.from(bytes))
}finally{await browser.close()}
