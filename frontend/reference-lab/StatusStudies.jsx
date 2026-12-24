import React,{useState,useEffect} from 'react'
import specs from './status.json'
import './status.css'

function Skeleton({n}){
 const lines=(widths)=>widths.map((width,i)=><i key={i} style={{width:width+'%'}}/>)
 const rows=[0,1,2]
 switch(n){
  case 5:return <div className="mock-code">{lines([44,66,55,24])}</div>
  case 6:return <aside>{lines([95,70])}<footer>{lines([25,25])}</footer></aside>
  case 7:return rows.map(i=><section key={i}><b/>{lines([65])}</section>)
  case 8:return <div className="mock-receipt">{lines([45])}{rows.map(i=><section key={i}>{lines([55,20])}</section>)}<hr/>{lines([85])}</div>
  case 9:return <>{lines([40])}<div className="mock-bars">{[52,81,41,96,60].map(h=><i key={h} style={{height:h}}/>)}</div></>
  case 10:return <section><b style={{width:'35%',height:90,borderRadius:8}}/><div style={{flex:1}}>{lines([80,100,50])}</div></section>
 }
}

function Count({active,still}){
 const [value,set]=useState(0)
 useEffect(()=>{
  if(!active||still)return
  const start=performance.now()
  let frame
  function tick(now){
   const t=Math.max(0,Math.min(1,(now-start)/800))
   set(Math.round(218*(1-(1-t)**3)))
   if(t<1)frame=requestAnimationFrame(tick)
  }
  frame=requestAnimationFrame(tick)
  return ()=>cancelAnimationFrame(frame)
 },[active,still])
 return <strong aria-hidden="true" className="count">{active?(still?218:value):0}</strong>
}

export default function StatusStudies({item,paused,reduce}){
 const n=Number(item.id.slice(-3))
 const [step,set]=useState(0)
 const [hidden,hide]=useState(document.hidden)
 const on=step>0
 const still=paused||reduce||hidden
 useEffect(()=>{
  const sync=()=>hide(document.hidden)
  document.addEventListener('visibilitychange',sync)
  return ()=>document.removeEventListener('visibilitychange',sync)
 },[])
 useEffect(()=>{
  if(!on||paused||hidden||![13,24].includes(n))return
  const t=setTimeout(()=>set(0),4000)
  return ()=>clearTimeout(t)
 },[on,paused,hidden,n])
 const text=['','Overview','Workspace','Stage '+step+' of 3','Members ready','const total = 218','Cookie choices','Three team members','Receipt · $32','Report · 218 views','Workspace summary','5 active','75% complete','View saved','Report ready','Now reviewing invitations','Approved','Connected','New permission report','75% complete','Three updates','218 requests','218 requests','Asha is typing','Message from Asha'][n]
 function visual(){
  if(n<3)return <div className="curtain">{text}
    {Array.from({length:n===1?2:7},(_,i)=><i key={i} style={{width:100/(n===1?2:7)+'%',left:100*i/(n===1?2:7)+'%',
      transform:on?(n===1?'translateX('+(i?100:-100)+'%)':'translateY(-102%)'):'none',transitionDelay:n===2?i*35+'ms':'0s'}}/>)}</div>
  if(n===3)return <ol>{['Import','Review','Publish'].map((name,i)=><li key={name} className={step>i?'checked':''}>{step>i?'✓ ':''}{name}</li>)}</ol>
  if(n===4)return on?text:<div className="status-spinner"/>
  if(n<=10)return on?<strong>{text}</strong>:<div className="loading-shape" aria-hidden="true"><Skeleton n={n}/></div>
  if(n===11)return <b className="halo-count"><i/>{on?5:4} active</b>
  if(n===12)return <div className="load-track" role="progressbar" aria-label="Example progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow={on?75:undefined}><span className={on?'known':''}/></div>
  if(n===13||n===14||n===24)return on?<aside className={'notice-sample s'+n}>
    <strong>{text}</strong><p>{n===24?'Access review tomorrow':'Sample workspace'}</p>
    <button onClick={()=>set(0)}>{n===13?'Undo':'Dismiss'}</button></aside>:<p>Notifications clear</p>
  if(n===15)return <div className={'island '+(on?'wide':'')}>{on?text:'Idle'}</div>
  if(n===16)return <span key={step} className="approval">{on?text:'Pending'}</span>
  if(n===17)return <span className={'connection '+(on?'online':'')}>{on?text:'Disconnected'}</span>
  if(n===18)return <details onToggle={e=>set(Number(e.currentTarget.open))}><summary>Release news</summary>{text}</details>
  if(n===19)return <svg viewBox="0 0 100 100" width="132" role="img" aria-label={on?text:'0%'}>
   <circle cx="50" cy="50" r="44" fill="none" pathLength="100" stroke="#199584" strokeWidth="7" strokeDasharray="100" strokeDashoffset={on?25:100}/>
   <text x="50" y="55" fill="currentColor" textAnchor="middle">{on?'75%':'0%'}</text></svg>
  if(n===20)return on?<ul>{['Invited','Joined','Verified'].map((v,i)=><li key={v} style={{animationDelay:i*90+'ms'}}>{v}</li>)}</ul>:'No updates'
  if(n===21)return <Count active={on} still={still}/>
  if(n===22)return <div className="count-scroll" tabIndex={0} role="region" aria-label="Scroll to total" onScroll={e=>set(Number(e.target.scrollTop>30))}>
    <p>Scroll to total</p><Count active={on} still={still}/></div>
  return on?<div className="typing" aria-hidden="true"><i/><i/><i/></div>:'Chat idle'
 }
 return <div className={'status-study'+(still?' still':'')}>
   <small>Simulation · {specs[n-1].effect}</small>
   <div className="status-window">{visual()}</div>
   <output>{on?text:n>=4&&n<=10?'Loading sample':'Ready to preview'}</output>
   {n!==18&&n!==22&&<button onClick={()=>set((step+1)%(n===3?4:2))}>{on?'Advance':'Run sample'}</button>}
 </div>
}
