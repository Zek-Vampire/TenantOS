import React,{useState} from 'react'
import {Viewport} from './Viewport.jsx'
import specs from './lighting.json'
import {LightProbeGenerator} from 'three/addons/lights/LightProbeGenerator.js'
import {RectAreaLightUniformsLib} from 'three/addons/lights/RectAreaLightUniformsLib.js'
import {IESLoader} from 'three/addons/loaders/IESLoader.js'
import {Reflector} from 'three/addons/objects/Reflector.js'
import {SubsurfaceScatteringShader} from 'three/addons/shaders/SubsurfaceScatteringShader.js'
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js'
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js'
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js'
import {AfterimagePass} from 'three/addons/postprocessing/AfterimagePass.js'
import {BokehPass} from 'three/addons/postprocessing/BokehPass.js'
import {SSAOPass} from 'three/addons/postprocessing/SSAOPass.js'
import {LUTPass} from 'three/addons/postprocessing/LUTPass.js'
import {ShaderPass} from 'three/addons/postprocessing/ShaderPass.js'
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js'
import './lighting.css'

function paint(draw){
 const el=document.createElement('canvas')
 el.width=el.height=256
 draw(el.getContext('2d'))
 return el
}

async function build({T,scene,renderer,camera,light,n}){
 const cleanup=[]
 const hold=resource=>{cleanup.push(()=>resource.dispose());return resource}
 const result={dispose:()=>cleanup.forEach(fn=>fn())}
 function add(geometry,material,x=0,y=0,z=0){
  const mesh=new T.Mesh(geometry,material)
  mesh.position.set(x,y,z)
  scene.add(mesh)
  return mesh
 }
 function cube(cool){
  const images=Array.from({length:6},(_,i)=>paint(c=>{
   c.fillStyle=(cool?['#286694','#156575','#ffffff']:['#bc4224','#f0cc77','#ffeede'])[i%3]
   c.fillRect(0,0,256,256)
   c.fillStyle='#0a1524';c.fillRect(0,160,256,96)
  }))
  const texture=hold(new T.CubeTexture(images))
  texture.colorSpace=T.SRGBColorSpace
  texture.needsUpdate=true
  return texture
 }
 const metal=hold(new T.MeshPhysicalMaterial({color:0x45adac,roughness:.26}))
 const obj=add(new T.SphereGeometry(1.17,64,48),metal)
 const ground=add(new T.PlaneGeometry(20,18),new T.MeshStandardMaterial({color:0x2b4052}),0,-1.24)
 ground.rotation.x=-Math.PI/2
 const warm=add(new T.BoxGeometry(.8,.8,.8),new T.MeshStandardMaterial({color:0xf49b47}),1.6,-.72,-.3)
 const far=add(new T.TorusGeometry(1,.14,16,60),new T.MeshStandardMaterial({color:0xe66a52}),-1.85,.5,-2)
 if(n===1){
  metal.clearcoatRoughness=.05
  result.update=t=>metal.clearcoat=t
 }else if(n===2){
  const canvas=paint(()=>{})
  const map=new T.CanvasTexture(canvas)
  const c=canvas.getContext('2d')
  ground.material.map=map;ground.material.color.set(0xffffff)
  ground.scale.set(.35,.36,1)
  metal.transmission=.75
  result.update=t=>{
   c.fillStyle='#073952';c.fillRect(0,0,256,256)
   c.fillStyle='rgba(103,230,226,.15)'
   const normal=new T.Vector3(),incident=new T.Vector3(0,-1,0)
   for(let i=0;i<210;i++)for(let j=0;j<210;j++){
    const nx=.26*Math.cos(i*.09+3*t)*Math.sin(j*.07)
    const nz=.21*Math.sin(i*.09+3*t)*Math.cos(j*.07)
    normal.set(nx,1,nz).normalize()
    const eta=1/1.333,dot=normal.dot(incident)
    const dir=incident.clone().multiplyScalar(eta).addScaledVector(normal,-eta*dot-Math.sqrt(1-eta*eta*(1-dot*dot)))
    c.fillRect(23+i-dir.x*210/dir.y,23+j-dir.z*210/dir.y,1.2,1.2)
   }
   map.needsUpdate=true
  }
 }else if(n===3){
  const target=hold(new T.WebGLCubeRenderTarget(64))
  const capture=new T.CubeCamera(.1,32,target)
  metal.envMap=target.texture;metal.metalness=.95;metal.roughness=.08
  result.update=t=>{
   warm.position.x=2.3*Math.cos(3*t)
   warm.position.z=2.3*Math.sin(3*t)
   obj.visible=false;capture.update(renderer,scene);obj.visible=true
  }
 }else if(n===4){
  obj.material=new T.ShaderMaterial({uniforms:{first:{value:cube(true)},second:{value:cube(false)},blend:{value:0}},
   vertexShader:'varying vec3 dir;void main(){vec4 p=modelViewMatrix*vec4(position,1.);dir=reflect(normalize(p.xyz),normalMatrix*normal);gl_Position=projectionMatrix*p;}',
   fragmentShader:'varying vec3 dir;uniform samplerCube first;uniform samplerCube second;uniform float blend;void main(){gl_FragColor=mix(textureCube(first,dir),textureCube(second,dir),blend);}'})
  result.update=t=>obj.material.uniforms.blend.value=t
 }else if(n===5||n===6){
  const amount={value:0}
  for(const m of [obj,ground,warm,far]){
   m.material.onBeforeCompile=s=>{
    s.uniforms.density=amount
    s.vertexShader='varying float altitude;\n'+s.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\n altitude=(modelMatrix*vec4(transformed,1.)).y;')
    s.fragmentShader='varying float altitude;uniform float density;\n'+s.fragmentShader.replace('#include <fog_fragment>',
     'gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(.72,.78,.8),1.-exp(-density*'+(n===5?'length(vViewPosition)*.19':'max(0.,1.1-altitude)')+'));')
   }
  }
  result.update=t=>amount.value=t
 }else if(n===7){
  renderer.toneMapping=T.ACESFilmicToneMapping
  light.intensity=8;metal.emissive.setRGB(.1,1.7,2.6)
  result.update=t=>renderer.toneMappingExposure=.14+t*1.15
 }else if(n===8){
  const probe=LightProbeGenerator.fromCubeTexture(cube(false))
  scene.add(probe)
  result.update=t=>probe.intensity=t*4
 }else if(n===9||n===11){
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFSoftShadowMap
  ground.receiveShadow=true
  obj.castShadow=true
  warm.castShadow=true
  const point=new T.PointLight(0xffae62,32,0,2)
  point.castShadow=true
  point.shadow.mapSize.set(256,256)
  point.shadow.normalBias=.015
  cleanup.push(()=>point.shadow.dispose())
  point.position.set(2,1.5,1.8)
  scene.add(point);light.intensity=.6
  result.update=t=>{if(n===9)point.position.x=-3+6*t;else point.power=650*t}
 }else if(n===10){
  const ies=hold(new IESLoader().parse(['IESNA:LM-63-1995','TILT=NONE','1 800 1 7 1 1 2 0 0 0','1 1 12','0 15 30 45 60 75 90','0','950 830 450 140 40 10 0'].join('\n')))
  const map=new T.CanvasTexture(paint(c=>{
   const samples=ies.image.data
   for(let x=0;x<256;x++)for(let y=0;y<256;y++){
    const angle=Math.round(180/Math.PI*Math.atan(Math.hypot(x-128,y-128)/85))
    const value=T.DataUtils.fromHalfFloat(samples[angle])
    c.fillStyle='rgba(255,255,255,'+value+')';c.fillRect(x,y,1,1)
   }
  }))
  map.premultiplyAlpha=true;hold(map)
  const spot=new T.SpotLight(0xffddb2,90,12,1,.15)
  spot.map=map;light.intensity=.15
  scene.add(spot,spot.target)
  result.update=t=>spot.position.set(3*t-1.5,2,2.5)
 }else if(n===12){
  RectAreaLightUniformsLib.init()
  const area=new T.RectAreaLight(0x78caff,22,3,1)
  scene.add(area)
  result.update=t=>{area.position.set(-2+4*t,1,2);area.lookAt(0,0,0)}
 }else if(n===13){
  warm.material.wireframe=true;far.material.flatShading=true
  result.update=t=>{metal.roughness=t;metal.metalness=t}
 }else if(n===14){
  const matcap=new T.CanvasTexture(paint(c=>{
   const g=c.createRadialGradient(90,66,5,128,128,160)
   g.addColorStop(0,'white');g.addColorStop(.4,'#b46137');g.addColorStop(1,'#1c2141')
   c.fillStyle=g;c.fillRect(0,0,256,256)
  }))
  obj.material=new T.MeshMatcapMaterial({matcap})
  result.update=t=>obj.material.color.setHSL(.52*t,.55,.65)
 }else if(n===15){
  const ramp=new T.DataTexture(new Uint8Array([32,110,180,250]),4,1,T.RedFormat)
  ramp.needsUpdate=true
  obj.material=new T.MeshToonMaterial({gradientMap:ramp,color:0xf69e61})
  result.update=t=>light.position.x=8*t-4
 }else if(n===16){
  metal.thickness=.8;metal.ior=1.45;metal.roughness=.08
  warm.position.set(0,0,-2)
  result.update=t=>metal.transmission=t
 }else if(n===17){
  metal.metalness=.9;metal.envMap=cube(true)
  result.update=t=>metal.envMapIntensity=.1+3*t
 }else if(n===18){
  metal.displacementMap=new T.CanvasTexture(paint(c=>{
   for(let i=0;i<256;i+=20)for(let j=0;j<256;j+=20){c.fillStyle='white';c.fillRect(i,j,11,11)}
  }))
  result.update=t=>metal.displacementScale=.35*t
 }else if(n===19){
  const shader=SubsurfaceScatteringShader
  const uniforms=T.UniformsUtils.clone(shader.uniforms)
  uniforms.thicknessMap.value=hold(new T.CanvasTexture(paint(c=>{c.fillStyle='white';c.fillRect(0,0,256,256)})))
  uniforms.thicknessColor.value.set(0xff5533)
  uniforms.diffuse.value.set(0x3a180e)
  obj.material=new T.ShaderMaterial({uniforms,lights:true,vertexShader:shader.vertexShader,fragmentShader:shader.fragmentShader})
  light.position.set(1,1,-4)
  result.update=t=>uniforms.thicknessAttenuation.value=t
 }else if(n===20||n===21){
  obj.geometry.dispose();obj.geometry=new T.PlaneGeometry(3.4,2.15)
  obj.material=new T.MeshBasicMaterial()
  if(n===20){
   const video=document.createElement('video')
   video.muted=true;video.playsInline=true
   await new Promise((resolve,reject)=>{video.onloadeddata=resolve;video.onerror=reject;video.src='./tide.webm'})
   obj.material.map=new T.VideoTexture(video)
   obj.material.map.colorSpace=T.SRGBColorSpace
   video.onseeked=()=>{obj.material.map.needsUpdate=true;renderer.render(scene,camera)}
   result.update=t=>{video.currentTime=t*video.duration*.93}
   cleanup.push(()=>{video.onseeked=null;video.pause();video.removeAttribute('src');video.load()})
  }else{
   const el=document.createElement('section')
   el.append(document.createElement('h2'),document.createElement('p'))
   el.firstChild.textContent='Workspace'
   obj.material.map=new T.CanvasTexture(paint(()=>{}))
   result.update=t=>{
    el.lastChild.textContent=Math.round(t*100)+' requests'
    const c=obj.material.map.image.getContext('2d')
    c.fillStyle='#142e4d';c.fillRect(0,0,256,256)
    c.fillStyle='#93ebd2';c.font='26px sans-serif'
    for(const [i,child] of Array.from(el.children).entries())c.fillText(child.textContent,28,94+i*52)
    obj.material.map.needsUpdate=true
   }
  }
 }else if(n===22){
  ground.visible=false
  const mirror=new Reflector(new T.PlaneGeometry(12,12),{textureWidth:256,textureHeight:256})
  mirror.rotation.x=-Math.PI/2;mirror.position.y=-1.22
  scene.add(mirror);hold(mirror)
  result.update=t=>obj.position.x=t*2-1
 }else{
  const composer=hold(new EffectComposer(renderer))
  const render=hold(new RenderPass(scene,camera))
  composer.addPass(render)
  let pass
  if(n<=24){
   metal.emissive.setRGB(.2,2,1.4)
   warm.material.emissive.setRGB(.5,.21,.02)
   pass=new UnrealBloomPass(new T.Vector2(480,320),1,.5,n===24?1:.01)
   result.update=t=>pass.strength=1.2*t
  }else if(n===25){
   pass=new AfterimagePass(.88)
   result.update=t=>obj.position.x=t*3-1.5
  }else if(n===26){
   pass=new BokehPass(scene,camera,{focus:4,aperture:.025,maxblur:.024})
   result.update=t=>pass.uniforms.focus.value=4+t*6
  }else if(n===27){
   pass=new SSAOPass(scene,camera,480,320,16)
   pass.maxDistance=.3
   result.update=t=>pass.kernelRadius=1+20*t
  }else if(n===30){
   const pixels=new Uint8Array(4*8**3)
   for(let i=0;i<512;i++)pixels.set([Math.floor(i/64)*36,(i>>3&7)*32,(i&7)*36,255],i*4)
   const lut=hold(new T.Data3DTexture(pixels,8,8,8))
   lut.minFilter=lut.magFilter=T.LinearFilter
   lut.needsUpdate=true
   pass=new LUTPass({lut})
   result.update=t=>pass.intensity=t
  }else{
   const operation=n===28?
    'float shift=power*.045*sin(floor(vUv.y*30.)*13.);c.r=texture2D(tDiffuse,vUv+vec2(shift,0.)).r;c.b=texture2D(tDiffuse,vUv-vec2(shift,0.)).b;':
    'vec2 delta=(vec2(.28,.78)-vUv)*.04;vec2 uv=vUv;for(int i=0;i<24;i++){uv+=delta;c.rgb+=power*.06*max(texture2D(tDiffuse,uv).rgb-.4,0.);}'
   pass=new ShaderPass({uniforms:{tDiffuse:{value:null},power:{value:0}},
    vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'varying vec2 vUv;uniform sampler2D tDiffuse;uniform float power;void main(){vec4 c=texture2D(tDiffuse,vUv);'+operation+'gl_FragColor=c;}'})
   result.update=t=>pass.uniforms.power.value=t
  }
  composer.addPass(hold(pass));composer.addPass(hold(new OutputPass()))
  result.draw=()=>composer.render(.016)
 }
 return result
}

export default function LightStudies({item}){
 const [value,set]=useState(0)
 const n=Number(item.id.slice(-3)),label=specs[n-1].effect
 return <div className="light-study">
  <Viewport build={build} n={n} t={value/100} label={label}/>
  <label>{label}<input type="range" value={value} onChange={e=>set(+e.target.value)}/></label>
  <output>{value}%</output>
 </div>
}
