import React,{useState,useId,useEffect} from 'react'
import specs from './vectors.json'
import './vectors.css'

const paths=['M28 115Q105 12 180 115','M24 52C132 42 80 174 196 132']
function Vector({n,t}){
 const key=useId().replaceAll(':','')
 const glow='url(#'+key+'glow)'
 const fill='url(#'+key+'color)'
 const pulse=Math.sin(t*Math.PI)
 const angle=t*2*Math.PI
 const frame={x:24,y:50,width:172,height:80,rx:14,pathLength:100}
 const orbit={fill:'none',stroke:'#99ead8',strokeWidth:3,strokeDashoffset:-100*t}
 function node(x,y,r=8){return <circle cx={x} cy={y} r={r} fill="#ffd395"/>}
 function packet(d,i){
  const q=t*(i?-1:1)
  return <g key={i}><path d={d} fill="none" stroke="#58959f"/>
   <path d={d} pathLength="100" {...orbit} strokeDasharray="12 88" strokeDashoffset={-q*100}/>
   {node(i?24:28,i?52:115)}{node(i?196:180,i?132:115)}</g>
 }
 function draw(){
  if([1,2,6,7,9,10,11].includes(n))return <>
   <rect {...frame} fill="#14344b" stroke="#547082"/>
   {n===1&&<rect {...frame} {...orbit} strokeDasharray="9 2 5 2 2 80"/>}
   {n===2&&<rect {...frame} {...orbit} strokeDasharray="28 72" filter={glow}/>}
   {n===6&&<rect {...frame} {...orbit} strokeLinecap="round" strokeWidth="6" strokeDasharray="1 99"/>}
   {n===7&&<rect {...frame} fill="none" stroke={fill} strokeWidth="4"/>}
   {n===9&&[1,-1].map(i=><rect key={i} {...frame} {...orbit} stroke={i>0?'#95efeb':'#ffca80'} strokeDashoffset={i*t*100} strokeDasharray="11 89"/>)}
   {n===10&&<rect {...frame} fill="none" stroke={fill} strokeWidth="6"/>}
   {n===11&&<rect {...frame} fill="none" stroke="#ffcf8c" opacity={.4+.6*pulse} strokeWidth={2+5*pulse} filter={glow}/>}
   {n!==2&&<text x="110" y="96" textAnchor="middle" fill="white">Workspace</text>}
  </>
  if(n===3||n===20)return <>
   {Array.from({length:8},(_,i)=><g key={i} transform={'rotate('+i*45+' 110 90)'}>
    <path d="M110 16V38H118V72" stroke="#51727f" fill="none"/>
    {n===3?<path d="M110 16V38H118V72" {...orbit} pathLength="100" strokeDasharray="24 76" filter={glow}/>:
     node(110,16,3+4*(.5+.5*Math.cos(angle-i*.785)))}
   </g>)}
   <rect x="88" y="68" width="44" height="44" rx="6" fill="#5ce8d2"/>
  </>
  switch(n){
   case 4:return <><g filter={'url(#'+key+'merge)'}>{node(53+40*t,90,33)}{node(167-40*t,90,33)}</g>
    <text x={46+40*t} y="96">✦</text><text x={160-40*t} y="96">✚</text></>
   case 5:return packet(paths[0],0)
   case 8:return <><ellipse cx={55+110*t} cy="90" rx="52" ry="45" fill="#85e7ff" filter={'url(#'+key+'soft)'}/>
    <rect {...frame} fill="#112840" stroke="#628697"/></>
   case 12:return paths.map(packet)
   case 13:return <path fill="#8be6d6" d={'M110 22 C'+(158+46*t)+' 25 207 115 144 '+(133+30*t)+' S'+(26+40*t)+' 154 38 96 S49 '+(90-80*t)+' 110 22Z'}/>
   case 14:return <><path id={key+'arc'} d="M-10 138Q110 -32 230 138" stroke="#47717a" fill="none"/>
    <text fill="white" fontSize="12"><textPath href={'#'+key+'arc'} startOffset={5+t*50+'%'}>FOLLOW THE TIDE</textPath></text></>
   case 15:return <path d="M110 14L187 128H33Z" stroke="#bdf6ed" strokeWidth="3" pathLength="100" strokeDasharray="100" strokeDashoffset={Math.max(0,100-t*155)} fill="#59dfbd" fillOpacity={Math.max(0,(t-.65)/.35)}/>
   case 16:return Array.from({length:20},(_,i)=><g key={i} transform={'rotate('+i*18+' 110 90)'}>{node(110,90-t*(i%2?80:55),5-t*3)}</g>)
   case 17:return <g filter={'url(#'+key+'warp)'}>{['#ff749b','#6df9e1'].map((c,i)=><text key={c} x={46+i*pulse*10} y="104" fontSize="40" fill={c}>Signal</text>)}</g>
   case 18:return <path fill="#8de9cf" d={Array.from({length:81},(_,i)=>(i?'L':'M')+(30+i*2)+' '+(62+16*Math.sin(i*.11+angle))).join(' ')+'L190 137H30Z'}/>
   case 19:return <circle cx="110" cy="90" r="68" fill={fill}/>
  }
 }
 return <svg viewBox="0 0 220 180" aria-hidden="true">
  <defs>
   <filter id={key+'soft'} x="-80%" width="260%" y="-80%" height="260%"><feGaussianBlur stdDeviation="12"/></filter>
   <filter id={key+'glow'}><feGaussianBlur stdDeviation="3" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
   <filter id={key+'merge'}><feGaussianBlur stdDeviation="5"/><feColorMatrix values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 18 -7"/></filter>
   <filter id={key+'warp'}><feTurbulence baseFrequency="0.02 0.14" result="noise"/><feDisplacementMap in="SourceGraphic" in2="noise" scale={20*pulse}/></filter>
   <linearGradient id={key+'color'} gradientTransform={n===10?'rotate('+t*360+' .5 .5)':'translate('+(t*1.6-.8)+' .1) rotate(20)'} spreadMethod="reflect">
    <stop stopColor="#268096"/><stop offset=".48" stopColor="#fff4c6"/><stop offset="1" stopColor="#734587"/>
   </linearGradient>
  </defs>
  {draw()}
 </svg>
}

export default function VectorStudies({item,paused,reduce}){
 const n=Number(item.id.slice(-3))
 const [time,set]=useState(0)
 const [running,run]=useState(false)
 const [hidden,hide]=useState(document.hidden)
 useEffect(()=>{
  const sync=()=>hide(document.hidden)
  document.addEventListener('visibilitychange',sync)
  return ()=>document.removeEventListener('visibilitychange',sync)
 },[])
 useEffect(()=>{
  if(!running||paused||hidden||reduce)return
  const start=performance.now()-time*1600
  let frame
  function step(now){
   const t=Math.min(1,Math.max(0,(now-start)/1600))
   set(t)
   if(t<1)frame=requestAnimationFrame(step)
   else run(false)
  }
  frame=requestAnimationFrame(step)
  return ()=>cancelAnimationFrame(frame)
 },[paused,hidden,running,reduce])
 const t=reduce?1:time
 return <div className="vector-study">
  <div className="vector-space"><Vector n={n} t={t}/>
   {n===2&&<input aria-label="Workspace" placeholder="Workspace"/>}</div>
  {!reduce?<><button onClick={()=>{if(time===1)set(0);run(!running)}}>{running?'Stop':'Play'}</button>
   <label>Frame<input type="range" value={Math.round(time*100)} onChange={e=>{run(false);set(+e.target.value/100)}}/></label>
   {n===14&&<div className="vector-scroll" tabIndex={0} onScroll={e=>{run(false);set(e.target.scrollTop/(e.target.scrollHeight-e.target.clientHeight))}}><p>Scroll to move text</p></div>}
   </>:<p>Static preview</p>}
  <p>{specs[n-1].effect}</p>
 </div>
}
