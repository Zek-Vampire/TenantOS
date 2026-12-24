import React,{useEffect,useRef,useState} from 'react'
import specs from './heroes.json'
import {renderer} from './filters'
import './heroes.css'

const features=['Review membership','Assign roles','Track capacity']
const colors=['#fd906c','#ffd389','#88dfca','#8db0ff']
function Coast({step}){
 const canvas=useRef(),gl=useRef()
 useEffect(()=>{
   gl.current=renderer(canvas.current)
   if(!gl.current)canvas.current.hidden=true
   return ()=>gl.current?.dispose()
 },[])
 useEffect(()=>gl.current?.paint(4,step*.4,320,160),[step])
 return <canvas width="640" height="320" ref={canvas}/>
}
export function Hero({item,paused,reduce}){
 const n=Number(item.id.slice(-3)),spec=specs[n-1]
 const [step,set]=useState(0)
 const video=useRef(),story=useRef()
 const active=step!==0
 const [error,fail]=useState(false)
 useEffect(()=>{
   const v=video.current
   if(!v)return
   const stop=()=>{v.pause();set(0)}
   const hide=()=>{if(document.hidden)stop()}
   if(paused||reduce)stop()
   document.addEventListener('visibilitychange',hide)
   return ()=>{v.pause();document.removeEventListener('visibilitychange',hide)}
 },[paused,reduce])
 const advance=()=>{
   const next=(step+1)%([12,13,14].includes(n)?3:2)
   if(n===12)story.current.scrollTop=next*190
   if(n===10&&!reduce&&!error){
     if(active)video.current.pause()
     else video.current.play().catch(()=>fail(true))
   }
   set(next)
 }
 const track=(logos=false)=><div className="hero-track" style={{transform:'translateX(-'+step*100+'%)'}}>
  {features.map((f,i)=><div key={f} aria-hidden={step!==i}>{logos?['◒ Reef   /   ◇ Cove','✳ Solar   /   ▲ Peak','◉ Iris   /   ◆ Vale'][i]:<><b>0{i+1}</b> {f}</>}</div>)}
 </div>
 const art=()=>{
  switch(n){
   case 1:return <strong>↗</strong>
   case 2:return <div>{features.map((f,i)=><p key={f}>{f}{active&&<small>{['Spot stale invitations','Limit access by task','See seats in use'][i]}</small>}</p>)}</div>
   case 3:return <i className="morph"/>
   case 4:case 6:return colors.map((background,i)=><i key={background} style={{background,'--i':i}}>{n===4?'JMAR'[i]:''}</i>)
   case 5:return <Coast step={step}/>
   case 7:return Array.from({length:70},(_,i)=><i key={i} style={{opacity:.2+((i*13+step*11)%17)/21}}/>)
   case 8:return <i className="chrome"/>
   case 9:return active?<b>Three tools · One workspace</b>:null
   case 10:return reduce||error?null:<video ref={video} muted playsInline src="./tide.webm" onError={()=>fail(true)} onEnded={()=>set(0)}/>
   case 11:return [42,64,32,80,54,90].map((h,i)=><i key={i} style={{height:(active?h:100-h)+'%'}}/>)
   case 12:return <div ref={story} tabIndex={0} role="region" aria-label="Feature story" className="story" onScroll={e=>set(Math.round(e.currentTarget.scrollTop/190))}><b>Workspace guide</b>{features.map((f,i)=><p key={f}>0{i+1} / {f}</p>)}</div>
   case 13:case 14:return track(n===14)
   case 15:return <strong>◒</strong>
   case 16:return <div><strong>{active?'18':'24'}</strong><p>{active?'roles reviewed':'seats assigned'}</p></div>
  }
 }
 return <section className={'hero h'+n+(active?' on':'')} data-step={step}>
   <div className="hero-text">
    <b>FIELDWORK / 0{step+1}</b>
    <h2>{n===16&&active?'Access at a glance':'Room to grow'}</h2>
    <p>{n===11?(active?'90 seats this week':'10 seats last week'):n===10&&(reduce||error)?'Static coastal preview':'Plan access for a changing team.'}</p>
    <button onClick={advance}>{n===10?(reduce||error?'Change still':active?'Stop':'Play'):n===1?'Explore':spec.trigger}</button>
   </div>
   <div className="hero-art">{art()}</div>
   {n===16&&<aside>Team operations · {active?'Permissions':'Capacity'} report</aside>}
 </section>
}
