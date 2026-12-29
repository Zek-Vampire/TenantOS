import React,{useState,useEffect,useRef} from 'react'
import specs from './scroll.json'
import './scroll.css'

const clamp=x=>Math.min(1,Math.max(0,x))
const panels=['Harbor','Estuary','Open sea']
const frames=Array.from({length:12},(_,i)=>'data:image/svg+xml,'+encodeURIComponent(
 '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="180"><rect width="360" height="180" fill="hsl('+(204+i*4)+',42%,34%)"/><circle cx="'+(35+i*25)+'" cy="'+(110-72*Math.sin(Math.PI*i/11))+'" r="27" fill="#ffd28d"/><path d="M0 116 Q100 76 200 116 T400 116 V180 H0Z" fill="#0c3641"/></svg>'
))

function Scene({n,p,v,still,entered}){
 const image=<img src={frames[5]} alt="Sun over water"/>
 const tile=<strong className="sc-tile">Harbor</strong>
 const phase=clamp((p-.25)*2)
 switch(n){
  case 1:return <div style={{clipPath:'circle('+(8+p*70)+'% at center)'}}>{image}</div>
  case 2:return panels.map((name,i)=><strong key={name} className="sc-stack" style={{transform:'translateY('+(i*34+210*(1-clamp(p*3-i)))+'px)'}}>{name}</strong>)
  case 3:return <label>Reading progress<progress value={p} max="1"/></label>
  case 4:return <strong style={{letterSpacing:Math.abs(v)*8+'px',transform:'translateX('+v*24+'px)'}}>TIDELINE</strong>
  case 5:return <div style={{filter:'blur('+(1-p)*10+'px)',opacity:p}}>{tile}</div>
  case 6:return <div style={{opacity:entered?1:0,transform:'translateX('+(entered?0:-65)+'px)',transition:still?'none':'transform 220ms,opacity 220ms'}}>{tile}</div>
  case 7:return <div>{panels.map((name,i)=>{
    const t=clamp((p-i*.25)*2)
    return <p key={name} style={{opacity:t,transform:'translateY('+(1-t)*30+'px)'}}>{name}</p>
  })}</div>
  case 8:return <p>{'Follow the tide out to sea'.split(' ').map((w,i)=><span key={w} style={{opacity:p*6>=i+1?1:.18}}>{w} </span>)}</p>
  case 9:return <section style={{transform:'scale('+(1+.15*p)+')'}}><small>Chapter {Math.min(3,1+Math.floor(p*3))}</small><h2>{panels[Math.min(2,Math.floor(p*3))]}</h2></section>
  case 10:return <svg viewBox="0 0 100 100" width="152" role="img" aria-label="Stage completion">
    <circle cx="50" cy="50" r="42" fill="none" stroke="#91ead1" strokeWidth="6" pathLength="100" strokeDasharray="100" strokeDashoffset={100-phase*100}/>
    <text x="50" y="55" fill="white" textAnchor="middle">{Math.round(phase*100)}%</text></svg>
  case 11:return <div style={{transform:'skewY('+v*15+'deg) scaleX('+(1-.3*Math.abs(v))+')'}}>{tile}</div>
  case 12:return <div style={{clipPath:'polygon(0 0,'+(p*130)+'% 0,'+(p*130-30)+'% 100%,0 100%)'}}>{image}</div>
  case 13:return [0,1,2].map(i=><div key={i} className="sc-depth" style={{transform:'translate3d('+(p-.5)*(i+1)*20+'px,'+i*42+'px,'+(i-2)*95+'px)'}}>{panels[i]}</div>)
  case 14:return <div style={{transform:'translateZ('+(p*300-240)+'px) rotateY('+(1-p)*40+'deg)'}}>{tile}</div>
  case 15:return <img src={frames[Math.round(p*11)]} alt={'Sun study frame '+(Math.round(p*11)+1)}/>
  case 16:return <><img src={frames[10]} alt="Evening"/><div className="sc-noise">{Array.from({length:180},(_,i)=>
    <i key={i} style={{opacity:Math.sin(i*71.31)*.5+.5>p?1:0,backgroundImage:'url("'+frames[0]+'")',backgroundPosition:i%18*100/17+'% '+Math.floor(i/18)*100/9+'%'}}/>)}</div></>
  case 17:return <section style={{opacity:Math.abs(1-2*p),transform:'translateX('+(p<.5?-p:1-p)*90+'px)'}}><h2>{p<.5?'Overview':'Reports'}</h2><p>{p<.5?'3 workspaces':'February usage'}</p></section>
  case 18:return <>{tile}<div className="sc-curtain" style={{transform:'translateY(-'+100*clamp((p-.7)/.3)+'%)'}}>Loading {Math.round(100*clamp(p/.7))}%</div></>
  case 19:return <div className="sc-carousel" style={{transform:'rotateY('+(-p*270)+'deg)'}}>{panels.concat('Inlet').map((title,i)=><img key={i} src={frames[i*3]} alt={title} style={{transform:'rotateY('+i*90+'deg) translateZ(78px)'}}/>)}</div>
  case 20:return <strong className="sc-title">LOW<img style={{width:p*42+'%'}} src={frames[6]} alt=""/>TIDE</strong>
  case 21:return <strong>{Array.from('CURRENT').map((c,i)=>{
    const t=clamp((p-i*.08)*2)
    return <span key={i} style={{display:'inline-block',opacity:1-t,transform:'translateY(-'+t*70+'px) rotate('+t*60+'deg)'}}>{c}</span>
  })}</strong>
 }
}

export default function Scroll({item,paused,reduce}){
 const n=Number(item.id.slice(-3))
 const transition=n>=16&&n<=18
 const [p,set]=useState(0)
 const [v,speed]=useState(0)
 const [running,run]=useState(false)
 const [hidden,hide]=useState(document.hidden)
 const stopped=paused||hidden
 const pane=useRef()
 const marker=useRef()
 const [entered,enter]=useState(false)
 useEffect(()=>{
  if(n!==6||stopped||reduce)return
  const observer=new IntersectionObserver(([entry])=>enter(entry.isIntersecting),{root:pane.current})
  observer.observe(marker.current)
  return ()=>observer.disconnect()
 },[n,stopped,reduce])
 const clock=useRef({at:0,pos:0})
 const timer=useRef()

 useEffect(()=>{
  const sync=()=>hide(document.hidden)
  document.addEventListener('visibilitychange',sync)
  return ()=>{document.removeEventListener('visibilitychange',sync);clearTimeout(timer.current)}
 },[])
 useEffect(()=>{
  if(!running||stopped)return
  if(reduce){set(1);run(false);return}
  const origin=performance.now()-p*650
  let frame
  function tick(now){
   const next=clamp((now-origin)/650)
   set(next)
   if(next<1)frame=requestAnimationFrame(tick)
   else run(false)
  }
  frame=requestAnimationFrame(tick)
  return ()=>cancelAnimationFrame(frame)
 },[running,stopped,reduce])
 function measure(){
  if(stopped||transition)return
  const el=pane.current,now=performance.now()
  const next=clamp(el.scrollTop/Math.max(1,el.scrollHeight-el.clientHeight))
  const last=clock.current
  if(n===4||n===11){
   if(next===last.pos)return
   speed(Math.max(-1,Math.min(1,(next-last.pos)*300/Math.min(120,Math.max(16,now-last.at)))))
   clearTimeout(timer.current)
   timer.current=setTimeout(()=>speed(0),180)
  }
  clock.current={at:now,pos:next}
  set(next)
 }
 const position=reduce&&!transition&&n!==3?(n===21?0:1):p
 return <div className="scroll-demo">
  <div className="scroll-pane" tabIndex={transition?-1:0} role="region" aria-label="Coastal study" ref={pane} onScroll={measure}>
   <div className="sc-pin"><Scene n={n} p={position} entered={reduce||entered} v={reduce?0:v} still={reduce||stopped}/></div>
   {!transition&&<div aria-hidden="true" style={{height:600,paddingTop:195,boxSizing:"border-box"}}><div ref={marker} style={{height:405}}/></div>}
  </div>
  {transition?<button disabled={running} onClick={()=>{set(0);run(true)}}>{p===1?'Replay':'Start'}</button>:
   <label>Scroll position<input type="range" value={Math.round(p*100)} onChange={e=>{
    const el=pane.current
    el.scrollTop=(el.scrollHeight-el.clientHeight)*Number(e.target.value)/100
   }}/></label>}
  <output>{Math.round(p*100)}%</output><p>{specs[n-1].effect}</p>
 </div>
}
