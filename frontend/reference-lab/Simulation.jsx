import React,{useState,useCallback,useRef} from 'react'
import {Viewport} from './Viewport.jsx'
import {GPUComputationRenderer} from 'three/addons/misc/GPUComputationRenderer.js'
import specs from './simulation.json'
import LocalAudio from './LocalAudio.jsx'
import './simulation.css'

let physics
async function rigid({T,n,scene,renderer,steering}){
 const R=(await import('@dimforge/rapier3d-compat')).default
 physics??=R.init()
 await physics
 const world=new R.World({x:0,y:-9.81,z:0})
 const V=(x,y,z)=>({x,y,z})
 const floor=world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(0,-1.52,0))
 const material=new T.MeshStandardMaterial({color:0x437180,side:T.DoubleSide})
 let ground
 if(n===16){
  const heights=Float32Array.from({length:81},(_,i)=>.15*Math.sin(Math.floor(i/9)*.75)+.15)
  world.createCollider(R.ColliderDesc.heightfield(8,8,heights,V(6,3,5)),floor)
  const plane=new T.PlaneGeometry(6,5,8,8)
  plane.rotateX(-Math.PI/2)
  for(let i=0;i<81;i++)plane.attributes.position.setY(i,3*heights[(i%9)*9+Math.floor(i/9)])
  plane.computeVertexNormals()
  ground=new T.Mesh(plane,material)
 }else{
  ground=new T.Mesh(new T.BoxGeometry(8,.2,4),material)
  world.createCollider(R.ColliderDesc.cuboid(4,.1,2),floor)
 }
 ground.position.y=-1.52
 scene.add(ground)
 const count=n===14?27:n===16?6:1
 const shape=n===14?new T.BoxGeometry(.33,.33,.33):n===17?new T.BoxGeometry(1.4,.38,.74):new T.SphereGeometry(.24,20,16)
 const instances=new T.InstancedMesh(shape,new T.MeshStandardMaterial({color:0xffb15c}),count)
 instances.frustumCulled=false
 scene.add(instances)
 const bodies=[]
 for(let i=0;i<count;i++){
  const body=world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(
   n===17?-1:n===15?1.4:(i%6-2.5)*.55,n===17?-.44:n===15?.4:Math.floor(i/6)*.47,(i%3-1)*.2))
  const collider=n===14?R.ColliderDesc.cuboid(.165,.165,.165):n===17?R.ColliderDesc.cuboid(.7,.19,.37):R.ColliderDesc.ball(.24)
  world.createCollider(collider.setRestitution(.28),body)
  bodies.push(body)
 }
 let vehicle,rope
 const wheels=[]
 if(n===15){
  world.createImpulseJoint(R.JointData.spherical(V(0,2.92,-.2),V(-1.4,1,0)),floor,bodies[0],true)
  rope=new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(0,1.4,-.2),new T.Vector3()]),new T.LineBasicMaterial({color:0xffffff}))
  scene.add(rope)
 }
 if(n===17){
  vehicle=world.createVehicleController(bodies[0])
  vehicle.indexUpAxis=1;vehicle.setIndexForwardAxis=0
  for(const x of [-.46,.46])for(const z of [-.42,.42]){
   vehicle.addWheel(V(x,-.08,z),V(0,-1,0),V(0,0,-1),.34,.22)
   vehicle.setWheelEngineForce(wheels.length,.22)
   const wheel=new T.Mesh(new T.CylinderGeometry(.22,.22,.13,20),new T.MeshStandardMaterial({color:0x28303d}))
   wheel.rotation.x=Math.PI/2
   wheels.push({wheel,x,z});scene.add(wheel)
  }
 }
 const matrix=new T.Matrix4(),unit=new T.Vector3(1,1,1)
 return {update:t=>{
  if(vehicle){
   for(const j of [2,3])vehicle.setWheelSteering(j,steering.current*Math.PI/180)
   renderer.domElement.dataset.steering=vehicle.wheelSteering(2)
  }
  if(t>0)for(let j=0;j<15;j++){vehicle?.updateVehicle(1/60);world.step()}
  bodies.forEach((body,i)=>{
   const p=body.translation(),q=body.rotation()
   matrix.compose(new T.Vector3(p.x,p.y,p.z),new T.Quaternion(q.x,q.y,q.z,q.w),unit)
   instances.setMatrixAt(i,matrix)
   if(rope){rope.geometry.attributes.position.setXYZ(1,p.x,p.y,p.z);rope.geometry.attributes.position.needsUpdate=true}
   wheels.forEach(({wheel,x,z},j)=>{
    wheel.position.set(x,-.08-vehicle.wheelSuspensionLength(j),z).applyMatrix4(matrix)
    wheel.quaternion.set(q.x,q.y,q.z,q.w)
    wheel.rotateY(vehicle.wheelSteering(j)).rotateX(Math.PI/2).rotateY(vehicle.wheelRotation(j))
   })
  })
  instances.instanceMatrix.needsUpdate=true
  renderer.domElement.dataset.body=JSON.stringify(bodies[0].translation())
 },dispose:()=>world.free()}
}

function gpu({T,n,scene,renderer}){
 const side=n===4?8:n===7?12:24
 const compute=new GPUComputationRenderer(side,side,renderer)
 const source=compute.createTexture()
 const uv=[]
 for(let i=0;i<side*side;i++){
  const u=(i%side+.5)/side,v=(Math.floor(i/side)+.5)/side
  uv.push(u,v)
  const p=[(u-.5)*3.7,(v-.5)*3,.012*Math.cos(i),.012*Math.sin(i)]
  if(n===10)p.splice(0,4,Math.exp(-100*((u-.5)**2+(v-.5)**2)),0,0,0)
  if(n===5)p.splice(2,2,0,0)
  source.image.data.set(p,i*4)
 }
 const equation={
  4:'vec2 a=vec2(0.);for(int i=0;i<64;i++){vec4 q=texture2D(state,(vec2(i%8,i/8)+.5)/8.);vec2 d=q.xy-p.xy;float r=length(d);if(r>.01&&r<1.)a+=d*.00045+(q.zw-p.zw)*.015-d*.00004/(r*r);}p.zw+=a-p.xy*.0003;p.xy+=p.zw;',
  5:'if(uv.y<.95){vec2 f=vec2(.0008,-.002);for(int i=0;i<4;i++){vec2 stepUV=i==0?vec2(1,0):i==1?vec2(-1,0):i==2?vec2(0,1):vec2(0,-1);vec2 d=texture2D(state,uv+stepUV/resolution).xy-p.xy;float r=length(d);float rest=i<2?3.7/24.:3./24.;if(r>.001)f+=.23*d*(r-rest)/r;}p.zw=p.zw*.96+f;p.xy+=p.zw;}',
  6:'p.zw=p.zw*.97+vec2(-p.y,p.x)*.0015-p.xy*.002;p.xy+=p.zw;',
  7:'vec2 force=vec2(0.,-.001);for(int i=0;i<144;i++){vec4 q=texture2D(state,(vec2(i%12,i/12)+.5)/12.);vec2 d=p.xy-q.xy;float r=length(d);if(r>.001&&r<.35)force+=normalize(d)*(.31-r)*.014+(q.zw-p.zw)*.012;}p.zw=p.zw*.98+force;p.xy+=p.zw;if(p.y< -1.6){p.y=-1.6;p.w=abs(p.w)*.65;}',
  8:'p.y-=.052+abs(p.w);p.x+=.004;if(p.y< -1.8)p.y+=3.6;',
  9:'p.x+=sin(p.y*3.+uv.x*23.)*.012;p.y-=.008+abs(p.w);if(p.y< -1.8)p.y+=3.6;',
  10:'vec2 d=1./resolution;float lap=texture2D(state,uv+vec2(d.x,0)).x+texture2D(state,uv-vec2(d.x,0)).x+texture2D(state,uv+vec2(0,d.y)).x+texture2D(state,uv-vec2(0,d.y)).x-4.*p.x;p.y=(p.y+.18*lap)*.995;p.x+=p.y;'
 }[n]
 const variable=compute.addVariable('state','void main(){vec2 uv=gl_FragCoord.xy/resolution;vec4 p=texture2D(state,uv);'+equation+'gl_FragColor=p;}',source)
 compute.setVariableDependencies(variable,[variable])
 const error=compute.init()
 if(error)throw Error(error)
 const meshMode=n===5||n===10
 const geo=new T.PlaneGeometry(4,3,side-1,side-1)
 geo.setAttribute('coord',new T.Float32BufferAttribute(uv,2))
 if(!meshMode)geo.setIndex(null)
 const material=new T.ShaderMaterial({wireframe:meshMode,side:T.DoubleSide,uniforms:{grid:{value:null}},
  vertexShader:'attribute vec2 coord;uniform sampler2D grid;varying vec2 vel;void main(){vec4 p=texture2D(grid,coord);vel=p.zw;vec3 q='+(n===10?'vec3(position.x,p.x*2.,position.y)':'vec3(p.xy,0.)')+';gl_Position=projectionMatrix*modelViewMatrix*vec4(q,1.);gl_PointSize='+(n===4?'15.':n===9?'5.':'7.')+';}',
  fragmentShader:'varying vec2 vel;void main(){'+(n===4?'vec2 d=gl_PointCoord-.5;float a=atan(vel.y,vel.x);d=mat2(cos(a),-sin(a),sin(a),cos(a))*d;if(abs(d.y)>.24-d.x*.45)discard;':n===8?'if(abs(gl_PointCoord.x-.5)>.09)discard;':meshMode?'':'if(distance(gl_PointCoord,vec2(.5))>.47)discard;')+'gl_FragColor=vec4(.45,.88,.94,1.);}'})
 const mesh=meshMode?new T.Mesh(geo,material):new T.Points(geo,material)
 if(n===10)mesh.rotation.x=.45
 scene.add(mesh)
 let frames=0
 return {update:t=>{
  if(t>0)for(let i=0;i<8;i++){compute.compute();frames++}
  material.uniforms.grid.value=compute.getCurrentRenderTarget(variable).texture
  renderer.domElement.dataset.steps=String(frames)
 },dispose:()=>{variable.material.dispose();compute.dispose()}}
}

function build(ctx){
 const {T,n,scene}=ctx
 if(n>=14)return rigid(ctx)
 if(n>=4&&n<=10)return gpu(ctx)
 if(n===13){
  const water=new T.PlaneGeometry(9,6,80,60)
  const surface=new T.Mesh(water,new T.MeshStandardMaterial({color:0x208fb7,roughness:.28,side:T.DoubleSide}))
  surface.rotation.x=-1.12
  scene.add(surface)
  return {update:t=>{
   const pos=water.attributes.position
   for(let i=0;i<pos.count;i++)pos.setZ(i,.16*Math.sin(pos.getX(i)*4+t*14)+.13*Math.cos(pos.getY(i)*5+t*9))
   pos.needsUpdate=true
   water.computeVertexNormals()
  }}
 }
 if(n===3){
  const beads=Array.from({length:14},(_,i)=>{
   const mesh=new T.Mesh(new T.SphereGeometry(.19,16,10),new T.MeshStandardMaterial({color:i%2?0xffbc77:0x64d9bd}))
   mesh.position.set(i%5*.46-1,Math.floor(i/5)*.42+.5,0);scene.add(mesh)
   return {mesh,velocity:new T.Vector3((i%4-1.5)*.01,0,0)}
  })
  return {update:t=>{
   if(!t)return
   for(let j=0;j<16;j++){
    beads.forEach(({mesh,velocity},i)=>{
     velocity.y-=.003
     const p=mesh.position.add(velocity)
     if(p.y< -1.65){p.y=-1.65;velocity.y=Math.abs(velocity.y)*.68}
     if(Math.abs(p.x)>2.2){p.x=Math.sign(p.x)*2.2;velocity.x*=-.9}
     for(const other of beads.slice(i+1)){
      const d=p.clone().sub(other.mesh.position),r=d.length()
      if(r>=.38||!r)continue
      d.normalize()
      const v=Math.min(0,velocity.clone().sub(other.velocity).dot(d))
      p.addScaledVector(d,(.38-r)/2);other.mesh.position.addScaledVector(d,(r-.38)/2)
      velocity.addScaledVector(d,-.9*v);other.velocity.addScaledVector(d,.9*v)
     }
    })
   }
  }}
 }
 const pos=new T.Float32BufferAttribute(new Float32Array(900),3)
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',pos)
 const dots=new T.Points(geo,new T.PointsMaterial({size:n===1?.058:.087,color:n===2?0xffc477:0x8bedee}))
 dots.frustumCulled=false
 scene.add(dots)
 return {update:t=>{
  for(let i=0;i<300;i++){
   const a=i*2.4+t*6,r=.09+i/180
   if(n===1)pos.setXYZ(i,Math.sin(i*12)*2.6,((i*.793+t)%1-.5)*3.5,Math.cos(i*45))
   else if(n===2)pos.setXYZ(i,r*Math.cos(a),r*Math.sin(a),0)
   else pos.setXYZ(i,Math.sin(a)*1.5,Math.cos(i*.7)*.8,Math.cos(a)*1.5)
  }
  pos.needsUpdate=true
 }}
}

export default function Simulation({item,paused,reduce}){
 const n=Number(item.id.slice(-3))
 const steering=useRef(0)
 const prepare=useCallback(ctx=>build({...ctx,steering}),[])
 const [step,set]=useState(0)
 const label=specs[n-1].effect
 if(n===11||n>=18)return <LocalAudio n={n} paused={paused} reduce={reduce}/>
 return <div className="simulation">
  <Viewport n={n} build={prepare} label={label} t={step/10}/>
  {n===17&&<label>Steer next frame
    <input type="range" defaultValue="0" min="-35" max="35" onChange={e=>{steering.current=Number(e.target.value)}}/>
  </label>}
  <button onClick={()=>set(step+1)}>Advance frame</button>
  <output>{label} · {step}</output>
 </div>
}
