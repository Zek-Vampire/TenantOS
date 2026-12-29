import React,{useEffect,useRef,useState} from 'react'
import * as T from 'three'

export function release(root){
 const resources=new Set()
 root.traverse(node=>{
  if(node.geometry)resources.add(node.geometry)
  if(node.isInstancedMesh)resources.add(node)
  if(node.skeleton)resources.add(node.skeleton)
  for(const material of [node.material].flat().filter(Boolean)){
   resources.add(material)
   for(const value of Object.values(material))if(value?.isTexture)resources.add(value)
  }
 })
 for(const resource of resources)resource.dispose()
}

export function Viewport({fallback,build,n,t,label,onPick}){
 const canvas=useRef(),handle=useRef()
 const [state,report]=useState('loading')
 useEffect(()=>{
  const el=canvas.current
  const context=el.getContext('webgl2',{antialias:true,preserveDrawingBuffer:true})
  if(!context){report('unsupported');return}
  const renderer=new T.WebGLRenderer({canvas:el,context,antialias:true,preserveDrawingBuffer:true})
  renderer.setSize(480,320,false)
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(42,1.5,.1,80)
  camera.position.set(0,1.2,6)
  camera.lookAt(0,0,0)
  scene.background=new T.Color(0x0b2130)
  const light=new T.DirectionalLight(0xffecd2,2.6)
  light.position.set(4,6,4)
  scene.add(light,new T.HemisphereLight(0xd5eeff,0x485565,1.7))
  let active=true,instance
  const draw=frame=>{
   instance?.update?.(frame)
   if(instance?.draw)instance.draw()
   else renderer.render(scene,camera)
   el.dataset.frame=String(frame)
   el.dataset.calls=String(renderer.info.render.calls)
  }
  Promise.resolve().then(()=>build({scene,camera,renderer,light,n,T})).then(result=>{
   instance=result
   if(!active){instance?.dispose?.();release(scene);return}
   handle.current={draw,pick:instance?.pick}
   draw(t)
   report('ready')
  }).catch(error=>{if(active){console.error(error);report('error')}})
  return ()=>{
   active=false
   handle.current=null
   instance?.dispose?.()
   release(scene)
   renderer.dispose()
   renderer.forceContextLoss()
  }
 },[build,n])
 useEffect(()=>{handle.current?.draw(t)},[t,state])
 return <>
  {state!=='unsupported'&&<canvas ref={canvas} aria-label={label} role="img" data-engine={state} style={{width:'100%',maxWidth:480,aspectRatio:'3/2',height:'auto',borderRadius:14}}
   onClick={e=>{
    const rect=e.currentTarget.getBoundingClientRect()
    const id=handle.current?.pick?.((e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height)
    if(id!=null)onPick?.(id)
   }}/>}
  {state==='unsupported'&&<figure><svg viewBox="0 0 240 140" role="img" aria-label={label}>{fallback||<g><path fill="#408581" d="M60 36L120 8L180 36L120 66Z"/><path fill="#1c5668" d="M60 36L120 66V132L60 102Z"/><path fill="#3575a8" d="M180 36L120 66V132L180 102Z"/></g>}</svg><figcaption>WebGL unavailable · {label}</figcaption></figure>}
  {state==='error'&&<p role="alert">Could not render scene</p>}
 </>
}
