import React,{useState,useEffect,useId} from 'react'
import specs from './charts.json'
import './charts.css'

const continents=[
 '  xxxx  xx   xxxx      ',
 ' xxxxxx    xxxxxxxxxxx ',
 'xxxxxxxx   xxxxxxxxxx  ',
 '  xxxx     xxxxxxxx x  ',
 '    xx    xxxx  x  x   ',
 '     xxx  xxxxx    x   ',
 '      xxx  xxx     xxx ',
 '      xx   xx     xxxx ',
 '      x             x  ',
 '     x                 '
]
function Earth({globe,angle,still}){
 const [turn,rotate]=useState(angle)
 useEffect(()=>{
  if(!globe||still||angle===turn)return
  const start=performance.now()
  let id
  function frame(now){
   const t=Math.min(1,Math.max(0,(now-start)/300))
   rotate(turn+(angle-turn)*t)
   if(t<1)id=requestAnimationFrame(frame)
  }
  id=requestAnimationFrame(frame)
  return ()=>cancelAnimationFrame(id)
 },[angle,still,globe])
 const dots=[]
 continents.forEach((row,y)=>[...row].forEach((c,x)=>{
  if(c===' ')return
  const lat=(4.5-y)*.27,lon=x/23*2*Math.PI+(still?angle:turn)
  if(globe&&Math.cos(lon)<0)return
  dots.push(<circle key={x+'-'+y} r={globe?2:3} fill="#90ebcb"
    cx={globe?120+70*Math.cos(lat)*Math.sin(lon):10+x*10} cy={globe?80-70*Math.sin(lat):14+y*14}/>)
 }))
 return <>{globe&&<circle cx="120" cy="80" r="72" fill="#215a73"/>}{dots}
  {!globe&&<circle cx={angle?138:44} cy={angle?42:36} r="6" fill="#ffbc58"/>}</>
}

function Plot({n,amount,active,index,still}){
 const key=useId().replaceAll(':','')
 const data=active?[30,55,75]:[20,35,40]
 const nodes=[2,3,2].flatMap((count,col)=>Array.from({length:count},(_,i)=>({x:36+84*col,y:80+(i-(count-1)/2)*46,col})))
 function body(){
  switch(n){
   case 1:return data.map((v,i)=><g key={i}><rect x={35+i*70} y={120-v} width="34" height={v} fill="#82dfc3"/>
    <text x={52+i*70} y={110-v}>{v}</text><text x={52+i*70} y="140">{['Mon','Tue','Wed'][i]}</text></g>)
   case 2:case 5:return <>
    <circle cx="120" cy="80" r="56" stroke="#435a84" strokeWidth={n===2?28:10}/>
    {[amount,...(n===5?[100-amount]:[])].map((v,i)=><circle key={i} cx="120" cy="80" r={56-i*16}
      pathLength="100" strokeDasharray="100" strokeDashoffset={100-v} stroke={i?'#feb962':'#76e5bc'} strokeWidth={n===2?28:10} transform="rotate(-90 120 80)"/>)}
    <text x="120" y="85">{amount}%</text></>
   case 3:return <><path d="M40 110A80 80 0 0 1 200 110" stroke="#79eaca" strokeWidth="12"/>
     <line x1="120" y1="110" x2={120-70*Math.cos(amount*Math.PI/100)} y2={110-70*Math.sin(amount*Math.PI/100)} stroke="#ffc481" strokeWidth="4"/>
     <text x="40" y="140">0</text><text x="200" y="140">100</text></>
   case 4:return <><rect x="20" y="65" width="200" height="30" fill="#345772"/><rect x="20" y="65" width={amount*2} height="30" fill="#8be2be"/>
     <text x="120" y="125">{amount} / 100</text></>
   case 6:case 8:case 12:return <>
    {n===8&&<rect x="20" y="20" width="200" height="40" fill="#933b56"/>}
    <path d="M20 20V120H220" stroke="white"/>
    <text x="15" y="15">100</text><text x="10" y="134">0</text>
    <polyline points={n===12?'25,96 70,96 88,60 105,105 140,'+(120-amount)+' 160,96 208,96':'40,'+(120-data[0])+' 120,'+(120-data[1])+' 200,'+(120-data[2])}
     stroke={'url(#'+key+')'} strokeWidth="4" pathLength="100" strokeDasharray="100" strokeDashoffset={n===12&&!active?55:0}/>
    {data.map((v,i)=><g key={i}><text x={40+i*80} y="147">{['Mon','Tue','Wed'][i]}</text>
      {n!==12&&<circle cx={40+i*80} cy={120-v} r="4" fill="#fff"/>}</g>)}
    {n===6&&<g transform={'translate('+(40+80*index)+' '+(92-data[index])+')'}><rect x="-20" y="-12" width="40" height="22" fill="#314655"/><text y="5">{data[index]}</text></g>}
   </>
   case 13:case 14:return <Earth still={still} globe={n===14} angle={active?2:0}/>
   case 16:return <>{nodes.flatMap((a,i)=>nodes.map((b,j)=>a.col+1===b.col?<line key={i+'-'+j} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={active?'#ffd095':'#688e9e'}/>:null))}
    {nodes.map(({x,y,col},i)=><circle key={i} cx={x} cy={y} r={active?11:7} style={{transitionDelay:col*90+'ms'}} fill="#73dfc0"/>)}</>
  }
 }
 return <svg viewBox="0 0 240 160" aria-hidden="true" fill="none">
  <defs><linearGradient id={key}><stop stopColor="#6ae7ee"/><stop offset="1" stopColor="#ffdb83"/></linearGradient></defs>
  {body()}
 </svg>
}

function Votes(){
 const [votes,set]=useState({Audit:2,Export:1})
 return <>{Object.entries(votes).sort((a,b)=>b[1]-a[1]).map(([label,v])=>
  <button key={label} aria-label={'Vote '+label} onClick={()=>set({...votes,[label]:v+1})}>{label} · {v}</button>)}
  <output>{votes.Audit+votes.Export} votes</output></>
}

export default function DataStudies({item,paused,reduce}){
 const n=Number(item.id.slice(-3))
 const [active,toggle]=useState(false)
 const [index,select]=useState(0)
 const [seconds,tick]=useState(0)
 useEffect(()=>{
  if(n!==9||paused||!active)return
  const start=performance.now()-seconds*1000
  const timer=setInterval(()=>{if(!document.hidden)tick(Math.floor((performance.now()-start)/1000))},200)
  return ()=>clearInterval(timer)
 },[active,n,paused])
 const amount=active?75:40
 const text=['',active?'Mon 30 · Tue 55 · Wed 75':'Mon 20 · Tue 35 · Wed 40',amount+' used · '+(100-amount)+' free',amount+' of 100',amount+'% complete',
  'Seats '+amount+'% · Storage '+(100-amount)+'%', ['Monday 20','Tuesday 35','Wednesday 40'][index],
  active?'1,218 requests':'1,082 requests',active?'Wed 75 above 60':'All days below 60',
  Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'),'',active?'Reviewed':'Created',active?'Trace complete':'Partial trace',
  active?'Europe':'North America',active?'Rotated 115 degrees':'Initial longitude',active?'After':'Before',active?'7 active nodes':'7 idle nodes',index+'% read'][n]
 function display(){
  if(n===7)return <div className="number-window" aria-hidden="true"><div style={{transform:active?'translateY(-50%)':'none'}}>1,082<br/>1,218</div></div>
  if(n===9)return <time>{text}</time>
  if(n===10)return <Votes/>
  if(n===11)return <ol><li>Created</li><li aria-current={active?'step':undefined}>{active?'✓ ':''}Reviewed</li></ol>
  if(n===15)return <pre>{active?'+ const count = rows.length':'- const count = 0'}</pre>
  if(n===17)return <><div className="spatial"><div style={{transform:'rotateY('+index*1.8+'deg)'}}/></div>
   <div tabIndex={0} role="region" aria-label="Scroll report" className="report-scroll" onScroll={e=>select(Math.round(100*e.target.scrollTop/(e.target.scrollHeight-e.target.clientHeight)))}>
   <p>Read the report</p><p>End of report</p></div></>
  return <Plot still={paused||reduce} n={n} amount={amount} active={active} index={index}/>
 }
 return <div className={'data-study'+(reduce||paused?' still':'')}>
  <small>Local example · {specs[n-1].effect}</small>
  {display()}
  {n!==10&&<output>{text}</output>}
  {n!==10&&n!==17&&<button onClick={()=>n===6?select((index+1)%3):toggle(!active)}>{n===9?(active?'Stop':'Start'):'Change data'}</button>}
 </div>
}
