import React,{useState,useRef,useEffect} from 'react'
import specs from './pointer.json'
import './pointer.css'

function Pendulum({position,still}){
 const arm=useRef()
 useEffect(()=>{
  const el=arm.current
  if(still){el.style.transform='none';return}
  let angle=position?-.65:0,omega=0,frame,previous=performance.now()
  function step(now){
   const dt=Math.min(.03,(now-previous)/1000)
   previous=now
   omega+=(-42*Math.sin(angle)-5*omega)*dt
   angle+=omega*dt
   el.style.transform='rotate('+angle+'rad)'
   if(Math.abs(angle)+Math.abs(omega)>.002)frame=requestAnimationFrame(step)
  }
  frame=requestAnimationFrame(step)
  return ()=>cancelAnimationFrame(frame)
 },[position,still])
 return <div className="strap" ref={arm}><b>Visitor</b></div>
}

function Burst({n}){
 return <div className={'bursts burst-'+n} aria-hidden="true">
  {Array.from({length:n===17?72:24},(_,i)=>{
   const a=2*Math.PI*i/24
   return <i key={i} style={{'--tx':n===17?(i%13-6)*5+'vw':Math.cos(a)*(n===13?100:62)+'px',
    '--ty':n===17?'112vh':(n===13?-Math.abs(Math.sin(a))*145:Math.sin(a)*65)+'px',
    left:n===17?((i*43)%100)+'%':'50%',animationDelay:(i%7)*18+'ms',
    color:['#fcd07c','#85ebcb','#fb899e'][i%3]}}>{n===16?'✦':'▰'}</i>
  })}
 </div>
}

function Art({n,x,y,count,still,over}){
 const at={left:x+'%',top:y+'%'}
 const offset=(k)=>'translate('+(x-50)*k+'px,'+(y-50)*k+'px)'
 switch(n){
  case 1:return <span className="pointer-mark" style={at}>⊕</span>
  case 2:return <span style={{transform:'rotate('+Math.atan2(y-50,x-50)+'rad)'}}>➤</span>
  case 3:return <>☆{count>0&&<span key={count} className="ripple-ring"/>}</>
  case 4:case 19:return <div className={n===19?'trail goo':'trail'}>{Array.from({length:5},(_,i)=>
   <i key={i} style={{...at,transitionDuration:(50+i*65)+'ms',scale:1-i*.12}}/>)}</div>
  case 5:return <svg viewBox="0 0 200 140" width="85%"><path fill="none" stroke="#6deeff" strokeWidth="3" strokeDasharray="80 590"
   strokeDashoffset={-x*6} d="M5 5L55 8L60 3L98 6L110 2L195 5L191 50L197 55L195 135L99 130L96 137L5 135L9 74L2 65Z"/></svg>
  case 6:return <Pendulum position={count} still={still}/>
  case 7:return <div className="beads">{[0,1,2].map(i=><span key={i}>{i+1}</span>)}<b style={{transform:'translateX('+(count%3)*100+'%)'}}/></div>
  case 8:return <div className={'paper '+(count%2?'crumpled':'')}>Draft</div>
  case 10:return <span className="pointer-mark" style={at}>◬</span>
  case 11:return <span className="pointer-mark smooth" style={at}>◯</span>
  case 12:return <span key={count} className={'pointer-mark '+(count?'spark':'')} style={at}>✧</span>
  case 13:case 16:case 17:return <>✓{count>0&&!still&&<Burst key={count} n={n}/>}</>
  case 14:return <strong className="magnet" style={{transform:offset(.6)}}>Open</strong>
  case 15:return <div className="mask-text" style={{clipPath:'circle(55px at '+x+'% '+y+'%)'}}>TIDE</div>
  case 18:return <span className="pointer-mark" style={at}>{['◆','⊙','✛'][count%3]}</span>
  case 20:return <><b style={{transform:offset(-.4)}}>◯</b><span style={{transform:offset(.8)}}>✦</span></>
  case 21:return <strong style={{opacity:over||count%2?1:0}}>3 updates</strong>
 }
}

export default function PointerStudies({item,reduce,paused}){
 const n=Number(item.id.slice(-3))
 const [point,move]=useState([50,50])
 const [count,set]=useState(0)
 const [over,hover]=useState(false)
 const [hidden,hide]=useState(document.hidden)
 useEffect(()=>{
  const sync=()=>hide(document.hidden)
  document.addEventListener('visibilitychange',sync)
  return ()=>document.removeEventListener('visibilitychange',sync)
 },[])
 const still=paused||reduce||hidden
 const action=[3,6,7,8,9,12,13,16,17,18,21].includes(n)
 function activate(){
  if(!action&&!still)move(point[0]===50?[72,32]:[50,50])
  set(count+1)
 }
 return <div className={'pointer-study p'+n+(still?' static':'')}>
  {n===9?<div className="pointer-field">
   <div className="drops" role="tablist" aria-label="Usage interval">
    <b style={{left:count%2?'50%':'0%'}}/>
    {['Day','Week'].map((label,i)=><button key={label} role="tab" id={'interval-'+i} aria-controls="interval-view"
     aria-selected={count===i} tabIndex={count===i?0:-1} onClick={()=>set(i)}
     onKeyDown={e=>{
      if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
       e.preventDefault()
       const next=e.key==='Home'?0:e.key==='End'?1:1-i
       set(next)
       document.getElementById('interval-'+next).focus()
      }
     }}>{label}</button>)}
   </div>
   <div role="tabpanel" tabIndex={0} id="interval-view" aria-labelledby={'interval-'+count}>{count?'390 requests':'70 requests'}</div>
  </div>:<button type="button" className="pointer-field" aria-label={specs[n-1].effect} onClick={activate}
   onPointerMove={e=>{
    if(still||e.pointerType!=='mouse'||!matchMedia('(pointer:fine)').matches)return
    const r=e.currentTarget.getBoundingClientRect()
    move([Math.round(100*(e.clientX-r.left)/r.width),Math.round(100*(e.clientY-r.top)/r.height)])
    hover(true)
   }} onPointerLeave={()=>{move([50,50]);hover(false)}}
   onKeyDown={e=>{
    if(!e.key.startsWith('Arrow')||still)return
    e.preventDefault()
    const clamp=x=>Math.max(0,Math.min(100,x))
    move([clamp(point[0]+({ArrowRight:15,ArrowLeft:-15}[e.key]||0)),clamp(point[1]+({ArrowDown:15,ArrowUp:-15}[e.key]||0))])
   }}>
   <Art n={n} x={point[0]} y={point[1]} count={count} over={over} still={still}/>
  </button>}
  <p>{specs[n-1].effect}</p>
  <output>{n===8?(count%2?'Deleted · activate to restore':'Draft ready'):n===9?(count%2?'Week':'Day'):n===7?'Selected '+(count%3+1):count?'Activated '+count:'Use arrows or activate'}</output>
  {n===1&&<small> {point.join(', ')}</small>}
 </div>
}
