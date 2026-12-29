import React,{useState,useEffect,useRef} from 'react'
import * as T from 'three'

function orient(panner,degrees){
 const angle=degrees*Math.PI/180
 panner.orientationX.value=Math.sin(angle)
 panner.orientationZ.value=Math.cos(angle)
}

function spectrum(canvas){
 const gl=canvas.getContext('webgl2')
 if(!gl)return null
 const renderer=new T.WebGLRenderer({canvas,context:gl})
 const samples=new Float32Array(128)
 const texture=new T.DataTexture(samples,128,1,T.RedFormat,T.FloatType)
 const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,0,1)
 const quad=new T.PlaneGeometry(2,2)
 const shader=new T.ShaderMaterial({
  uniforms:{signal:{value:texture}},
  vertexShader:'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader:'varying vec2 v;uniform sampler2D signal;void main(){float f=floor(v.x*64.);vec2 z=vec2(0.);for(int i=0;i<128;i++){float a=6.283185*f*float(i)/128.;z+=texture2D(signal,vec2((float(i)+.5)/128.,.5)).r*vec2(cos(a),sin(a));}float h=length(z)/16.;gl_FragColor=vec4(.07,.18,.26,1.)+step(v.y,h+.015)*vec4(.3,.6,.4,0.);}'})
 scene.add(new T.Mesh(quad,shader))
 return {paint:data=>{samples.set(data.subarray(0,128));texture.needsUpdate=true;renderer.render(scene,camera)},
  close:()=>{texture.dispose();shader.dispose();quad.dispose();renderer.dispose()}}
}

export default function LocalAudio({n,paused,reduce}){
 const ref=useRef(),current=useRef(),revision=useRef(0)
 const [file,load]=useState(null),[state,report]=useState('Choose local audio')
 const [bearing,turn]=useState(0)
 const [param,set]=useState(50)
 function stop(){
  revision.current++
  const job=current.current
  if(!job)return
  current.current=null
  cancelAnimationFrame(job.frame)
  job.gpu?.close()
  job.ctx.close()
 }
 useEffect(()=>{
  function halt(){if(current.current){stop();report('Stopped')}}
  const sync=()=>{if(document.hidden)halt()}
  const observer=new IntersectionObserver(entries=>{if(!entries[0].isIntersecting)halt()})
  observer.observe(ref.current)
  document.addEventListener('visibilitychange',sync)
  if(paused)halt()
  return ()=>{observer.disconnect();document.removeEventListener('visibilitychange',sync)}
 },[paused])
 useEffect(()=>stop,[])
 async function play(){
  stop()
  const token=revision.current
  try{
   const ctx=new AudioContext()
   const job=current.current={ctx}
   const buffer=await ctx.decodeAudioData(await file.arrayBuffer())
   if(token!==revision.current)return
   const source=ctx.createBufferSource(),analyser=ctx.createAnalyser(),gain=ctx.createGain()
   gain.gain.value=.22
   source.buffer=buffer
   analyser.fftSize=256
   let path=source
   if(n===18){
    const panner=ctx.createPanner()
    panner.panningModel='HRTF'
    panner.coneInnerAngle=60
    panner.coneOuterAngle=150
    panner.coneOuterGain=.12
    orient(panner,bearing)
    job.panner=panner
    panner.positionZ.value=-1
    panner.positionX.value=(param-50)/10
    job.control=panner.positionX;source.connect(panner);path=panner
   }
   if(n===21){
    const filter=ctx.createBiquadFilter()
    filter.frequency.value=100+param*80
    job.control=filter.frequency;source.connect(filter);path=filter
   }
   path.connect(analyser);analyser.connect(gain);gain.connect(ctx.destination)
   const start=ctx.currentTime+(n===20?param/100:0)
   const el=ref.current
   if(n===11)job.gpu=spectrum(el)
   const draw=job.gpu?null:el.getContext('2d')
   const bins=new Uint8Array(128),data=new Float32Array(256)
   let previous=-1
   function render(){
    if(token!==revision.current)return
    const time=ctx.currentTime-start
    if(time-previous>(reduce?.4:.04)){
     previous=time
     analyser.getFloatTimeDomainData(data)
     analyser.getByteFrequencyData(bins)
     if(job.gpu)job.gpu.paint(data)
     else if(draw){
      draw.fillStyle='#0c2942';draw.fillRect(0,0,320,130)
      draw.fillStyle='#69dfbe'
      bins.forEach((v,i)=>draw.fillRect(i*2.5,127-v/2,2,2+v/2))
     }
     el.dataset.frames=String(Number(el.dataset.frames||0)+1)
     el.dataset.elapsed=String(time)
     el.dataset.pipeline=job.gpu?'GPU DFT':n===11?'CPU fallback':'Web Audio'
    }
    job.frame=requestAnimationFrame(render)
   }
   source.onended=()=>{if(token===revision.current){stop();report('Finished')}}
   source.start(start);render()
   report(n===20?'Scheduled':'Playing')
  }catch{if(token===revision.current){stop();report('Unable to decode local audio')}}
 }
 return <div className="simulation">
  <label>Local audio · up to 8 MB<input type="file" accept="audio/*" onChange={e=>{
   stop()
   const next=e.target.files[0]
   const valid=next&&next.size<=8000000&&next.type.startsWith('audio/')
   load(valid?next:null);report(valid?'Ready':'Choose audio up to 8 MB')
  }}/></label>
  <canvas ref={ref} width="320" height="130" aria-label={n===11?'Fourier spectrum':'Audio levels'}/>
  {[18,20,21].includes(n)&&<label>{n===18?'Source position':n===20?'Start delay':'Low-pass cutoff'}
   <input type="range" value={param} onChange={e=>{
    const v=+e.target.value;set(v)
    if(current.current?.control)current.current.control.value=n===18?(v-50)/10:100+v*80
   }}/>
   {n===18?(param-50)/10+' m':n===20?param*10+' ms':100+param*80+' Hz'}</label>}
  {n===18&&<label>Source orientation
    <input type="range" min="-180" max="180" step="15" value={bearing} onChange={e=>{
     const degrees=Number(e.target.value)
     turn(degrees)
     if(current.current?.panner)orient(current.current.panner,degrees)
    }}/>{bearing}°
  </label>}
  <button disabled={!file||paused} onClick={play}>Play local audio</button>
  <button onClick={()=>{stop();report('Stopped')}}>Stop audio</button>
  <output>{state}</output>
 </div>
}
