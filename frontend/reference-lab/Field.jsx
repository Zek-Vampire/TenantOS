import React,{useEffect,useRef,useState} from 'react'
import {renderer} from './filters.js'

const {PI,sin,cos,hypot,abs}=Math
const tau=2*PI
const palette=['#47ccb4','#ffc880','#e88a84','#729eea']
function draw(c,n,t,x,y){
 const w=640,h=320
 const a=t*tau
 const path=(points,color,width=1)=>{
  c.strokeStyle=color;c.lineWidth=width;c.beginPath()
  for(const [x,y] of points)c.lineTo(x,y)
  c.stroke()
 }
 function circle(x,y,r,color){
  c.fillStyle=color;c.beginPath();c.arc(x,y,r,0,tau);c.fill()
 }
 function glow(x,y,r,color){
  const g=c.createRadialGradient(x,y,0,x,y,r)
  g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+'00')
  circle(x,y,r,g)
 }
 function grid(size,ox=0,oy=0,color='#88ebee40'){
  for(let i=-size;i<w+size;i+=size)path([[i+ox,0],[i+ox,h]],color)
  for(let i=-size;i<h+size;i+=size)path([[0,i+oy],[w,i+oy]],color)
 }
 c.fillStyle='#101e34';c.fillRect(0,0,w,h)
 if([1,11].includes(n)){
  if(n===11)grid(32)
  const z=640*t
  const f=u=>n===1?160+65*sin(u/96):160
  path(Array.from({length:641},(_,i)=>[i,f(i)]),'#477691',2)
  path(Array.from({length:76},(_,i)=>[z-i,f(z-i)]),'#77f4cc',4)
  glow(z,f(z),54,'#75ffd0')
 }else if([2,8,37,41,43,44].includes(n)){
  if(n===8){
   const grad=c.createLinearGradient(0,0,w,h)
   grad.addColorStop(0,'#28396d');grad.addColorStop(.5+.38*sin(a),'#57b9a2');grad.addColorStop(1,'#b83a65')
   c.fillStyle=grad;c.fillRect(0,0,w,h)
  }else if(n===37){
   for(let i=0;i<40;i++)glow(16*i,160+80*sin(i/8+a),100,'#44b69525')
  }else{
   const amount=n===2?1:n===43?2:4
   for(let i=0;i<amount;i++)glow(n===41&&i===0?x:320+210*sin(a+i*1.8),n===41&&i===0?y:160+100*cos(a+i*3),n===43?420:220,palette[i])
  }
 }else if(n===3){
  // Deterministic flock: alignment, separation and cohesion, replayable at any frame.
  const birds=Array.from({length:42},(_,i)=>[320+180*sin(i*12),160+120*cos(i*3),sin(i),cos(i)])
  for(let step=0;step<t*90;step++){
   for(const b of birds){
    let dx=(x-b[0])*.0004,dy=(y-b[1])*.0004
    for(const p of birds){
     const u=p[0]-b[0],v=p[1]-b[1],d=hypot(u,v)
     if(d>0&&d<76){
      dx+=u*(d<18?-.018:.0006)+(p[2]-b[2])*.025
      dy+=v*(d<18?-.018:.0006)+(p[3]-b[3])*.025
     }
    }
    const scale=Math.max(1,hypot(b[2]+dx,b[3]+dy)/3)
    b[2]=(b[2]+dx)/scale;b[3]=(b[3]+dy)/scale
    b[0]+=b[2];b[1]+=b[3]
   }
  }
  for(const [bx,by,u,v] of birds)path([[bx-u-v,by-v+u],[bx+u,by+v],[bx-u+v,by-v-u]],'#b1fbe9',2)
 }else if([4,10,14,34].includes(n)){
  for(let i=-384;i<w;i+=32){
   if(n===10)path(Array.from({length:15},(_,j)=>[i+j%2*12+t*32,j*25]),'#91d4dd')
   else path([[i+32*t,0],[i+32*t+(n===14?0:320),320]],n===14?'#ffdda4':'#559ba8',n===34?12:1)
  }
 }else if([9,35,39].includes(n)){
  for(let i=0;i<86;i++)circle((i*107)%w,(i*i*31)%h,1,'#ccc')
  for(let i=0;i<(n===9?3:22);i++){
   const u=(i*181+t*900)%850-90,v=(i*51+t*460)%480-80
   const z=n===39?w-u:u
   path([[z,v],[z+(n===39?92:-92),v-47]],n===35?'#ffb38a99':'#92cef4aa',2)
   glow(z,v,10,'#fff3bb')
  }
 }else if([12,13].includes(n)){
  function split(u,v,r,depth){
   c.strokeStyle=palette[depth%4];c.strokeRect(u,v,r,r)
   if(depth<5&&sin((u+v)*.01+depth+a)>.1||depth<2){
    for(const i of [0,1])for(const j of [0,1])if(n===12||i+j!==2)split(u+r*i/2,v+r*j/2,r/2,depth+1)
   }
  }
  split(0,0,320,0);split(320,0,320,0)
 }else if([18,19,31,47].includes(n)){
  if(n===19||n===47)glow(x,y,400,'#b27582')
  if(n===19){
    for(let y=0;y<h;y+=6)path([[0,y],[w,y+Math.sin(t*6+y)*9]],'#ffdbb655',1)
  }
  let seed=n===19?7:1+Math.floor(t*123)
  const rand=()=>((seed=seed*16807%2147483647)/2147483647)
  for(let i=0;i<17000;i++){
   c.fillStyle=rand()>.5?'#fff3':'#0004'
   c.fillRect(rand()*w,rand()*h,n===18?5:1,n===31?2:1)
  }
 }else if(n===21||n===36){
  for(let i=0;i<36;i++)path(Array.from({length:81},(_,j)=>{
   const d=hypot(j*8-x,i*10-y)
   return [j*8,i*10+(n===21?45*sin(j/13+a+i/9):sin(d/40-a)*80*Math.exp(-d/180))]
  }),palette[i%4]+'aa')
 }else if(n===22){
  for(let i=0;i<60;i++){
   const height=60+50*sin(i/5+a)+42*cos(i/4-a)
   c.fillStyle=palette[i%4];c.fillRect(i*11,160-height/2,8,height)
  }
 }else if(n===30){
  for(let i=0;i<80;i++)path([[x,y],[x+740*cos(i*.08+a),y+740*sin(i*.08+a)]],'#f8e4b82b',i%12+1)
 }else if(n===32){
  for(let i=-20;i<=20;i++)path([[320+i*10,54],[320+i*90,320]],'#dc78dc')
  for(let i=0;i<14;i++){const v=54+1.41**(i+t)*2;path([[0,v],[w,v]],'#668bff')}
 }else if(n===33){
  for(let i=0;i<8;i++){
   c.strokeStyle='#53c5bf';c.lineWidth=2;c.beginPath();c.arc(x,y,54*(i+t),0,tau);c.stroke()
  }
 }else if(n===38)glow(x,y,180+t*70,'#ffe6a6')
 else if([6,27,40,42,46].includes(n)){
  grid(n===6?32:n===27?60:n===40?18:42,24*t,n===42?42*t:0)
  if(n===46)grid(84,24*t,0,'#71eade')
 }else{
  const s=n===23?8:n===45?12:n===28?28:24
  for(let i=0;i<w+s;i+=s)for(let j=0;j<h+s;j+=s){
   const d=hypot(i-x,j-y),v=.5+.5*sin(i/67+j/48+a)
   if(n===28){
    const u=i*1.5,vv=j*1.73+(i/s%2)*24
    path(Array.from({length:7},(_,k)=>[u+s*cos(k*PI/3)+t*42,vv+s*sin(k*PI/3)]),'#2caaa6')
   }else if(n===23){
    if(v>[[0,.5],[.75,.25]][i/s%2][j/s%2])circle(i,j,3,'#4fd7ce')
   }else if([7,24,26,29].includes(n)){
    const power=n===26?.35+.18*sin(i*j+a):n===24?v:Math.exp(-d/(45+t*125))
    c.fillStyle='rgba(89,219,202,'+(.12+.75*power)+')'
    c.fillRect(i,j,s-(n===29?8:2),s-(n===29?8:2))
   }else circle(i,j,n===5?2+v*4:n===45?1+t:3,n===20?palette[Math.floor(v*3.99)]:'rgba(92,198,221,'+(.25+.7*v)+')')
  }
 }
}
export function Field({item,paused,reduce}){
 const n=Number(item.id.slice(-3))
 const [value,frame]=useState(33)
 const [point,aim]=useState([320,160])
 const ref=useRef()
 const engine=useRef()
 const shader=item.id.startsWith('R07')
 const [fallback,disable]=useState(false)
 useEffect(()=>{
   if(!shader)return
   engine.current=renderer(ref.current)
   if(!engine.current)disable(true)
   return ()=>engine.current?.dispose()
 },[shader])
 const [playing,play]=useState(false)
 const [system,set]=useState(()=>matchMedia('(prefers-reduced-motion: reduce)').matches)
 const reduced=system||reduce
 useEffect(()=>{
  const m=matchMedia('(prefers-reduced-motion: reduce)')
  const sync=()=>set(m.matches)
  m.addEventListener('change',sync)
  return ()=>m.removeEventListener('change',sync)
 },[])
 useEffect(()=>{
   if(!playing||paused||reduced)return
   const handle=setInterval(()=>{if(!document.hidden)frame(f=>(f+1)%101)},60)
   return ()=>clearInterval(handle)
 },[playing,paused,reduced])
 const t=value/100
 const svg=item.id.startsWith('R06')&&[15,16,17].includes(n)
 useEffect(()=>{
   if(svg)return
   if(shader)return engine.current?.paint(n,t,...point)
   const ctx=ref.current.getContext('2d')
   draw(ctx,n,t,...point)
 },[n,t,point,item.id,svg])
 if(fallback)return <section><p>WebGL unavailable · static coastal scene</p><svg viewBox="0 0 320 160" width="240"><rect width="320" height="160" fill="#ef9475"/><circle cx="160" cy="74" r="40" fill="#ffdc72"/><path d="M0 70Q120 128 320 78V160H0Z" fill="#196474"/></svg></section>
 return <>
  <div style={{width:'100%'}} onPointerMove={e=>{
   if(reduced||paused)return
   const b=e.currentTarget.getBoundingClientRect()
   aim([640*(e.clientX-b.left)/b.width,320*(e.clientY-b.top)/b.height])
  }}>
    {svg?<svg viewBox="0 0 640 320" aria-label={item.title}>
      {Array.from({length:12},(_,i)=><g key={i} fill={palette[i%4]} transform={'translate('+(i%4*158+70)+' '+(Math.floor(i/4)*110+50)+') rotate('+(n===16?t*360+i*15:t*60)+')'}>
       {n===17?<rect x="-40" width={30+t*90} height="15"/>:i%2?<circle r={26+t*12}/>:<rect x="-36" y="-36" width="72" height="72"/>}
      </g>)}
    </svg>:<canvas aria-label={item.title} ref={ref} width="640" height="320" style={{width:'100%'}}/>}
  </div>
  <label>Frame<input type="range" value={value} onChange={e=>{play(false);frame(Number(e.target.value))}}/></label>
  <button disabled={reduced} onClick={()=>play(!playing)}>{reduced?'Static':playing?'Hold':'Play'}</button>
 </>
}
