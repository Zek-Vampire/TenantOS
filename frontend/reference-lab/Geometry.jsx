import React,{useState} from 'react'
import {Viewport} from './Viewport.jsx'
import {ConvexGeometry} from 'three/addons/geometries/ConvexGeometry.js'
import {NURBSSurface} from 'three/addons/curves/NURBSSurface.js'
import {ParametricGeometry} from 'three/addons/geometries/ParametricGeometry.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {SVGLoader} from 'three/addons/loaders/SVGLoader.js'
import {MarchingCubes} from 'three/addons/objects/MarchingCubes.js'
import {MeshSurfaceSampler} from 'three/addons/math/MeshSurfaceSampler.js'
import pyramid from './pyramid.gltf?raw'
import packed from './packed.json'
import specs from './geometry.json'
import './geometry.css'

async function build({T,scene,camera,renderer,n}){
 const group=new T.Group()
 scene.add(group)
 const mint=0x39c9ae,gold=0xffb361
 const V=(...args)=>new T.Vector3(...args)
 const mat=(color=mint)=>new T.MeshStandardMaterial({color,roughness:.48,side:T.DoubleSide})
 function mesh(geometry,x=0,y=0,z=0,color=mint){
  const m=new T.Mesh(geometry,mat(color))
  m.position.set(x,y,z)
  group.add(m)
  return m
 }
 const ball=(r=1)=>new T.SphereGeometry(r,32,20)
 const box=(s=1)=>new T.BoxGeometry(s,s,s)
 const rotate=t=>{group.rotation.y=t*2.8}
 const mark=(key,value)=>renderer.domElement.dataset[key]=String(value)
 const result={update:rotate}
 if(n===1||n===24||n===25||n===26||n===27){
  mesh(box(),-1.6)
  mesh(new T.TorusGeometry(.68,.21,16,52),0,0,0,gold)
  mesh(new T.ConeGeometry(.62,1.4,6),1.65)
  if(n===24)result.update=t=>{camera.position.set(6*Math.sin(t*3),1,6*Math.cos(t*3));camera.lookAt(0,0,0)}
  if(n===25||n===26){
   const cams=[-3,3].map(x=>{
    const c=camera.clone()
    c.position.x=x;c.lookAt(0,0,0)
    c.aspect=.75;c.updateProjectionMatrix()
    c.viewport=new T.Vector4(x<0?0:240,0,240,320)
    return c
   })
   if(n===25){
    const array=new T.ArrayCamera(cams)
    array.position.copy(camera.position);array.updateMatrixWorld()
    for(const c of cams)c.updateMatrixWorld()
    result.draw=()=>renderer.render(scene,array)
   }else result.draw=()=>{
    renderer.setScissorTest(true)
    cams.forEach((cam,i)=>{
     renderer.setViewport(240*i,0,240,320)
     renderer.setScissor(240*i,0,240,320)
     scene.background.setHex(i?0x153d43:0x182640)
     renderer.render(scene,cam)
    })
    renderer.setScissorTest(false)
   }
  }
  if(n===27)result.update=t=>group.children.forEach((m,i)=>{m.position.y=Math.sin(i+t*5)*.7;m.rotation.x=t+i})
 }else if(n===2){
  mesh(new ConvexGeometry(Array.from({length:18},(_,i)=>V(Math.sin(i*7)*1.5,Math.cos(i*3),Math.sin(i*3.2)))))
 }else if(n===3||n===6){
  if(n===3){
   const shape=new T.Shape()
   shape.moveTo(-1,-1);shape.lineTo(1,-1);shape.lineTo(1,1);shape.lineTo(-1,1);shape.closePath()
   const hole=new T.Path()
   hole.absarc(0,0,.64,0,Math.PI*2,true)
   shape.holes.push(hole)
   mesh(new T.ExtrudeGeometry(shape,{depth:1,bevelEnabled:false}).center())
  }else{
   const paths=[[[0,0],[1.2,0],[1.2,-.3],[.75,-.3],[.75,-1.5],[.45,-1.5],[.45,-.3],[0,-.3]],[[0,0],[1,0],[1,-1.5],[.7,-1.5],[.7,-.3],[.3,-.3],[.3,-1.5],[0,-1.5]]]
   paths.forEach((path,i)=>mesh(new T.ExtrudeGeometry(new T.Shape(path.map(p=>new T.Vector2(...p))),{depth:.3,bevelSize:.025,bevelThickness:.03}),-1.2+i*1.4,.75))
  }
 }else if(n===4){
  const grid=[-1,0,1].map(x=>[-1,0,1].map(z=>new T.Vector4(1.6*x,x||z?-.45:2,z*1.6,1)))
  const knots=[0,0,0,1,1,1]
  const patch=new NURBSSurface(2,2,knots,knots,grid)
  const surface=mesh(new ParametricGeometry((u,v,p)=>patch.getPoint(u,v,p),22,22))
  result.update=t=>{
   patch.controlPoints[1][1].w=.1+8*t
   const pos=surface.geometry.attributes.position,pt=V()
   for(let i=0;i<pos.count;i++){
    patch.getPoint((i%23)/22,Math.floor(i/23)/22,pt)
    pos.setXYZ(i,pt.x,pt.y,pt.z)
   }
   pos.needsUpdate=true;surface.geometry.computeVertexNormals()
  }
 }else if(n===5||n===18){
  const points=[V(-2,0,0),V(-.8,1,.5),V(.7,-1,.4),V(2,0,0)]
  const curve=new T.CatmullRomCurve3(points)
  const handle=n===5?mesh(ball(.18),-.8,1,.5,gold):null
  const obj=mesh(n===5?new T.TubeGeometry(curve,60,.06,8,false):new T.BoxGeometry(4,.45,.45,64))
  const base=obj.geometry.attributes.position.clone()
  result.update=t=>{
   if(handle){
    handle.position.y=points[1].y=t*3-1.5
    obj.geometry.dispose();obj.geometry=new T.TubeGeometry(curve,60,.06,8,false)
   }else{
    const pos=obj.geometry.attributes.position
    for(let i=0;i<pos.count;i++){
     const p=curve.getPoint((base.getX(i)+2)/4)
     pos.setXYZ(i,base.getX(i),base.getY(i)+p.y*t,base.getZ(i)+p.z*t)
    }
    pos.needsUpdate=true;obj.geometry.computeVertexNormals()
   }
  }
 }else if(n>=7&&n<=10){
  const ray=new T.Raycaster()
  const count=n===10?150:9
  const instanced=new T.InstancedMesh(box(n===10?.09:.74),mat(0xffffff),count)
  const matrix=new T.Matrix4()
  const sample=n===10?new MeshSurfaceSampler(mesh(ball(1.15),0,0,0,0x21445e)).build():null
  const point=V()
  if(n>=9)group.add(instanced)
  for(let i=0;i<count;i++){
   const x=(i%3-1)*1.12,y=(Math.floor(i/3)-1)*1.1
   if(n>=9){
    if(sample)sample.sample(point)
    else point.set(x,y,0)
    instanced.setMatrixAt(i,matrix.makeTranslation(...point.toArray()))
    instanced.setColorAt(i,new T.Color(mint))
   }else mesh(box(.74),x,y)
  }
  result.update=t=>{
   if(n===10)return rotate(t)
   const index=Math.round(t*8)
   if(n===9){
    for(let i=0;i<9;i++)instanced.setColorAt(i,new T.Color(i===index?gold:mint))
    instanced.instanceColor.needsUpdate=true
   }else group.children.forEach((m,i)=>m.material.color.setHex(i===index?gold:mint))
  }
  if(n===8){
   const target=new T.WebGLRenderTarget(480,320)
   const colors=group.children.map((_,i)=>new T.MeshBasicMaterial({color:new T.Color((i+1)/255,0,0),toneMapped:false}))
   result.pick=(x,y)=>{
    const mats=group.children.map(m=>m.material)
    group.children.forEach((m,i)=>m.material=colors[i])
    const bg=scene.background;scene.background=new T.Color(0)
    renderer.setRenderTarget(target);renderer.render(scene,camera)
    const pixel=new Uint8Array(4)
    renderer.readRenderTargetPixels(target,Math.floor(x*480),Math.floor((1-y)*320),1,1,pixel)
    renderer.setRenderTarget(null)
    scene.background=bg
    group.children.forEach((m,i)=>m.material=mats[i])
    return pixel[0]?pixel[0]-1:null
   }
   result.dispose=()=>{target.dispose();colors.forEach(m=>m.dispose())}
  }else if(n!==10)result.pick=(x,y)=>{
   ray.setFromCamera(new T.Vector2(2*x-1,1-2*y),camera)
   const hit=ray.intersectObjects(group.children)[0]
   if(hit)return hit.instanceId??group.children.indexOf(hit.object)
  }
 }else if(n>=11&&n<=14){
  let source=pyramid
  if(n===14){
   const bytes=Uint8Array.from(atob(packed.gzip),s=>s.charCodeAt(0))
   source=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
   mark('decoded',source.length)
  }
  const asset=await new GLTFLoader().parseAsync(source,'')
  const model=asset.scene.children[0]
  model.geometry.computeVertexNormals()
  if(n===13){
   const copies=new T.InstancedMesh(model.geometry,model.material,3)
   for(let i=0;i<3;i++)copies.setMatrixAt(i,new T.Matrix4().makeScale(.53,.53,.53).setPosition((i-1)*1.35,0,0))
   group.add(copies)
  }else group.add(model)
  if(n===12){
   const ext=asset.parser.json.meshes[0].primitives[0].extensions.KHR_materials_variants
   const materials=[model.material,await asset.parser.getDependency('material',ext.mappings[0].material)]
   result.update=t=>{model.material=materials[Number(t>=.5)]}
   result.dispose=()=>materials.forEach(m=>m.dispose())
  }
 }else if(n===15){
  const svg=new SVGLoader().parse('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0 H90 L120 60 L60 110 L0 60Z"/></svg>')
  const icon=mesh(new T.ExtrudeGeometry(SVGLoader.createShapes(svg.paths[0]),{depth:28,bevelEnabled:false}).center())
  icon.scale.setScalar(.018)
 }else if(n===16){
  const lod=new T.LOD()
  group.add(lod)
  for(const [level,distance] of [[3,0],[1,6],[0,9]])lod.addLevel(new T.Mesh(new T.IcosahedronGeometry(1.3,level),mat()),distance)
  result.update=t=>{camera.position.z=4+t*7;lod.update(camera);mark('lod',lod.getCurrentLevel())}
 }else if(n===17){
  const surface=new MarchingCubes(32,mat(),false,false)
  surface.scale.setScalar(2)
  group.add(surface)
  result.update=t=>{surface.reset();for(const sign of [-1,1])surface.addBall(.5+sign*(.08+.18*t),.5,.5,1.65,10);surface.update()}
 }else if(n===19){
  const obj=mesh(ball(1.3))
  const target=obj.geometry.attributes.position.clone()
  for(let i=0;i<target.count;i++)target.setXYZ(i,target.getX(i)*1.45,target.getY(i)*.55,target.getZ(i))
  obj.geometry.morphAttributes.position=[target]
  obj.updateMorphTargets()
  result.update=t=>obj.morphTargetInfluences[0]=t
 }else if(n===20||n===21||n===23){
  function rig(x,length){
   const geo=new T.CylinderGeometry(.13,.19,length*2,12,30)
   geo.translate(0,length,0)
   const obj=new T.SkinnedMesh(geo,mat(x>0?gold:mint))
   const a=new T.Bone(),b=new T.Bone()
   a.name='shoulder';b.name='elbow'
   b.position.y=length
   a.add(b);obj.add(a)
   const indices=[],weights=[]
   for(let i=0;i<geo.attributes.position.count;i++){
    const mix=T.MathUtils.clamp((geo.attributes.position.getY(i)/length-.8)*2.5,0,1)
    indices.push(0,1,0,0);weights.push(1-mix,mix,0,0)
   }
   geo.setAttribute('skinIndex',new T.Uint16BufferAttribute(indices,4))
   geo.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4))
   obj.bind(new T.Skeleton([a,b]))
   obj.position.set(x,-1,0)
   group.add(obj)
   return [a,b]
  }
  const [a,b]=rig(n===23?-1:0,1.2)
  const target=n===23?rig(1,.85):null
  const tip=n===21?mesh(ball(.1),0,0,0,gold):null
  result.update=t=>{
   if(tip){
    const x=2*t-1,y=1.6
    const bend=Math.acos((x*x+y*y-2*1.44)/(2*1.44))
    a.rotation.z=Math.atan2(-x,y)-bend/2
    b.rotation.z=bend
    tip.position.set(x,y-1,0)
   }else{
    const poseA=[.42,-.82],poseB=[-.7,1.22]
    ;[a,b].forEach((joint,i)=>joint.rotation.z=T.MathUtils.lerp(poseA[i],poseB[i],t))
    if(target)for(const joint of target)joint.quaternion.copy([a,b].find(source=>source.name===joint.name).quaternion)
   }
  }
 }else if(n===22){
  const torso=mesh(new T.CapsuleGeometry(.34,.55),0,.43)
  const head=mesh(ball(.28),0,1.32,0,gold)
  const joints=[]
  for(const side of [-1,1])for(const upper of [false,true]){
   const pivot=new T.Group(),knee=new T.Group()
   pivot.position.set(side*(upper?.49:.22),upper?.78:-.06,0)
   const len=upper?.49:.64
   const limb=()=>{const m=new T.Mesh(new T.CapsuleGeometry(.1,len-.17),mat(upper?gold:mint));m.position.y=-len/2;return m}
   pivot.add(limb());knee.position.y=-len;knee.add(limb());pivot.add(knee);group.add(pivot)
   joints.push({side,upper,pivot,knee})
  }
  group.rotation.y=-.85
  result.update=t=>{
   const phase=t*2*Math.PI
   head.position.y=1.32+.05*Math.cos(phase*2)
   torso.position.y=.43+.05*Math.cos(phase*2)
   joints.forEach(({side,upper,pivot,knee})=>{
    pivot.rotation.x=side*Math.sin(phase)*(upper?-.42:.5)
    knee.rotation.x=upper?-.35:.7*Math.max(0,side*Math.cos(phase))
   })
  }
 }else if(n===28){
  mesh(ball(1.32),0,0,0,0x1d6080)
  for(let i=0;i<160;i++){
   const lon=i*2.4,lat=Math.acos(1-(2*i+1)/160)
   const pt=V().setFromSphericalCoords(1.33,lat,lon)
   if(Math.sin(pt.x*4+pt.y)+Math.cos(pt.z*3+pt.y*4)>.2)mesh(ball(.064),...pt.toArray(),gold)
  }
 }else if(n===29){
  const geometry=new T.BufferGeometry()
  const coords=new T.Float32BufferAttribute(new Float32Array(1200),3)
  geometry.setAttribute('position',coords)
  const cloud=new T.Points(geometry,new T.PointsMaterial({color:mint,size:.055}))
  cloud.frustumCulled=false;group.add(cloud)
  result.update=t=>{
   for(let i=0;i<400;i++){
    const p=V().setFromSphericalCoords(1.5,Math.acos(1-(2*i+1)/400),i*2.4)
    p.lerp(V(Math.sin(i*.09),i*.008-1.6,Math.cos(i*.09)),t)
    coords.setXYZ(i,p.x,p.y,p.z)
   }
   coords.needsUpdate=true
  }
 }
 return result
}

export default function Geometry({item}){
 const n=Number(item.id.slice(-3))
 const [frame,set]=useState(0)
 const pick=n>=7&&n<=9
 const label=specs[n-1].effect
 return <div className="mesh-study">
  <Viewport n={n} t={frame/(pick?8:100)} build={build} label={label} onPick={set}/>
  <label>{label}<input type="range" min="0" max={pick?8:100} value={frame} onChange={e=>set(+e.target.value)}/></label>
  <output>{pick?'Cube '+(frame+1):frame+'%'}</output>
 </div>
}
