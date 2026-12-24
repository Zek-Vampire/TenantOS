import React,{useEffect,useRef,useState} from 'react'
import './widgets.css'
import specs from './widgets.json'

const names=['Mina','Ben','Cora','Ali']
const portraits=names.map((name,i)=>'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="'+['#1b5366','#674039','#5e478b','#25624d'][i]+'"/><circle cx="50" cy="40" r="23" fill="#fac891"/><circle cx="50" cy="102" r="39" fill="white"/></svg>'))
const coast='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="360" height="180"><rect width="360" height="180" fill="#336472"/><circle cx="240" cy="65" r="39" fill="#ffc46a"/><path d="M0 140L110 74L200 126L290 82L360 124V180H0Z" fill="#0b2740"/></svg>')
function Face({i}){
 return <img width="48" height="48" src={portraits[i]} alt={names[i]}/>
}

function Orbit({n,on}){
 const cloud=n===53
 return <div aria-hidden="true" className={'orbit-box orbit'+n+(on?' going':'')}>
  <div>{Array.from({length:cloud?10:4},(_,i)=>{
   const r=n===59&&i%2?38:72
   return <b key={i} style={{transform:'rotate('+(i*(cloud?36:90))+'deg) translateX('+r+'px) rotate('+(-i*(cloud?36:90))+'deg) translateZ('+(cloud?Math.sin(i)*52:0)+'px)'}}>
    {cloud?'◇◆◎◐✦★◓△◁▽'[i]:n===55?'●':names[i][0]}</b>
  })}</div>
 </div>
}

function Clock({n,paused}){
 const [now,set]=useState(new Date())
 const [active,toggle]=useState(false)
 const [alarm,change]=useState('09:00')
 useEffect(()=>{
  if(paused)return
  const timer=setInterval(()=>{if(!document.hidden)set(new Date())},1000)
  return ()=>clearInterval(timer)
 },[paused])
 const time=now.toLocaleTimeString('en-GB',{timeZone:active&&n!==8?'UTC':undefined,hour12:n===49&&!active})
 return <>{n===13&&<img src={coast} width="100%" alt="Coast"/>}
  <time>{time}</time>
  {n===8&&<label>Alarm<input type="time" value={alarm} onChange={e=>change(e.target.value)}/></label>}
  <button onClick={()=>toggle(!active)}>{n===8?active?'Disarm':'Arm alarm':n===13?'Change zone':'Switch format'}</button>
  <output>{n===8?active?(time.startsWith(alarm)?'Alarm due':'Alarm set · '+alarm):'Off':active?'UTC':'Local'}</output></>
}

function Music({paused}){
 const player=useRef()
 const [file,set]=useState(null)
 const [state,report]=useState('Choose a local track')
 useEffect(()=>{
  const el=player.current
  if(!file)return
  const url=URL.createObjectURL(file)
  el.src=url
  const hide=()=>{if(document.hidden)el.pause()}
  document.addEventListener('visibilitychange',hide)
  return ()=>{document.removeEventListener('visibilitychange',hide);el.pause();el.removeAttribute('src');el.load();URL.revokeObjectURL(url)}
 },[file])
 useEffect(()=>{if(paused)player.current.pause()},[paused])
 return <><label>Local track<input type="file" accept="audio/*" onChange={e=>set(e.target.files[0])}/></label>
  <audio ref={player} controls style={{maxWidth:'100%'}} onPlaying={()=>report('Playing')} onPause={()=>report('Stopped')} onEnded={()=>report('Finished')}/>
  <button disabled={!file||paused} onClick={()=>{if(state==='Playing')player.current.pause();else player.current.play().catch(()=>report('Unsupported track'))}}>
   {state==='Playing'?'Stop sample':'Play sample'}</button>
  <output>{state}</output></>
}

function Study({paused}){
 const [active,set]=useState(false)
 const [time,tick]=useState(1500)
 useEffect(()=>{
  if(!active||paused||!time)return
  const id=setTimeout(()=>tick(time-1),1000)
  return ()=>clearTimeout(id)
 },[active,time,paused])
 return <><time>{Math.floor(time/60)}:{String(time%60).padStart(2,'0')}</time>
  <button onClick={()=>set(!active)}>{active?'Stop timer':'Start timer'}</button>
  <button onClick={()=>{set(false);tick(1500)}}>Reset timer</button></>
}

function Tasks({board}){
 const [rows,set]=useState(board?['Review']:['Alpha','Beta','Gamma'])
 const [done,finish]=useState(false)
 const drag=useRef(null)
 function place(source,dest){
  if(board){finish(dest==='Done');return}
  if(!rows.includes(source))return
  const next=rows.filter(x=>x!==source)
  next.splice(rows.indexOf(dest),0,source)
  set(next)
 }
 const drop=dest=>({onDragOver:e=>e.preventDefault(),onDrop:e=>{e.preventDefault();if(drag.current)place(drag.current,dest)}})
 const handle=name=>({draggable:true,onDragStart:()=>drag.current=name,onDragEnd:()=>drag.current=null})
 if(board)return <>{['Queue','Done'].map((stage,i)=><section key={stage} {...drop(stage)}><strong>{stage}</strong>
  {Boolean(i)===done&&<div {...handle('Review')}><Face i={0}/>Review · Access<button onClick={()=>finish(!done)}>Move Review</button></div>}</section>)}
  <output>{done?'Done':'Queue'} · Review</output></>
 return <><ol>{rows.map((name,i)=><li key={name} {...drop(name)} {...handle(name)}>
  <label><input type="checkbox"/>{name}</label>
  <button disabled={!i} onClick={()=>place(name,rows[i-1])}>Move {name} up</button>
  <button onClick={()=>set(rows.filter(x=>x!==name))}>Delete {name}</button></li>)}</ol>
  <output>{rows.length?rows[0]+' first':'No tasks'}</output></>
}

function Poll({n}){
 const dialog=useRef()
 const labels=n===43?['Morning','Evening']:n===44?['Audit','Billing']:['Yes','No']
 const [votes,set]=useState([])
 const options=labels.map(name=><label key={name}>
  <input name="choice" type={n===44?'checkbox':'radio'} checked={votes.includes(name)}
   onChange={e=>set(n===44?e.target.checked?[...votes,name]:votes.filter(v=>v!==name):[name])}/>{name}
  <progress max="100" value={Math.round(100*(1+Number(votes.includes(name)))/(2+votes.length))}/>
  {name} · {Math.round(100*(1+Number(votes.includes(name)))/(2+votes.length))}%</label>)
 return n===45?<><button onClick={()=>dialog.current.showModal()}>Open poll</button><dialog ref={dialog} aria-label="Choose">{options}
  <button onClick={()=>dialog.current.close()}>Close poll</button></dialog></>:options
}

export default function Widgets({item,paused,reduce}){
 const n=Number(item.id.slice(-3))
 const [count,set]=useState(0)
 const [value,type]=useState('')
 const [items,save]=useState([])
 const [hidden,hide]=useState(document.hidden)
 useEffect(()=>{
  const sync=()=>hide(document.hidden)
  document.addEventListener('visibilitychange',sync)
  return ()=>document.removeEventListener('visibilitychange',sync)
 },[])
 const on=count%2===1
 const more=(label,max=Infinity)=><button disabled={count>=max} onClick={()=>set(count+1)}>{label}</button>
 const faces=(size=3)=><div className="faces">{names.slice(0,size).map((name,i)=><Face key={name} i={i}/>)}</div>
 function render(){
  switch(n){
   case 1:return <>{faces()}{more('Show names')}{on&&<ul>{names.slice(0,3).map(v=><li key={v}>{v}</li>)}</ul>}</>
   case 2:return <>{['Owner','Viewer'].map((role,i)=><div key={role} className={'flip-card '+(on?'flipped':'')}><span>{names[i]}</span><b>{role}</b></div>)}{more('Flip')}</>
   case 3:return <><ul>{['Reports','Members'].map(name=><li key={name}><button onClick={()=>type(name)}>{name}</button></li>)}</ul><output>Viewing {value||'Home'}</output></>
   case 4:case 5:case 53:case 55:case 59:return <><Orbit n={n} on={on}/>{more(on?'Stop orbit':n===53?'Rotate icons':'Start orbit')}<output>{on?n===53?'Rotating':'Orbiting':'Still'}</output></>
   case 6:return <ul>{['Coast','Portrait'].map((label,i)=><li key={label}><button onClick={()=>type(label)}>View {label.toLowerCase()}</button>
    {value===label&&<><img width="100%" src={i?portraits[0]:coast} alt=""/><output>{label} selected</output></>}</li>)}</ul>
   case 7:return <>{more(on?'All entries':'Show credits')}<ul><li>Refund +$12</li>{!on&&<li>Payment −$32</li>}</ul><output>{on?'1 credit':'Net −$20'}</output></>
   case 8:case 13:case 49:return <Clock n={n} paused={paused}/>
   case 9:return <><div className="battery"><b className={on?'charging':''}/></div>{more(on?'Unplug':'Charge')}<output>{on?'Charging':'On battery'}</output></>
   case 10:return <><meter value={50+count*10} max="100"/><output>{50+count*10}%</output>{more('Increase charge',5)}</>
   case 11:return <><time dateTime="2026-12-22T10:00">22 Dec · 10 am</time>Access review{more(on?'Decline':'Accept event')}<output>{on?'Going':'Pending'}</output></>
   case 12:return <><ul><li>Breakfast 300 kcal</li>{count>0&&<li>{count} snacks × 150 kcal</li>}</ul><output>{300+150*count} kcal</output>{more('Log snack')}</>
   case 14:return <><svg viewBox="0 0 260 80" aria-hidden="true"><path d="M10 60Q60 0 140 44T250 20" fill="none" stroke="currentColor"/><circle cx={10+count*40} cy="40" r="7" fill="teal"/></svg>{more('Ride 1 km',6)}<output>{5+count} km</output></>
   case 15:return <><p>Parcel 42 · Main Street</p><progress max="3" value={count+1}/>{more('Track parcel',2)}<output>{['Dispatched','Out for delivery','Delivered'][count]}</output></>
   case 16:return <><strong>{['↑','↱','●'][count]}</strong><p>{['Straight · 200 m','Turn right · 90 m','Destination'][count]}</p>{more('Next turn',2)}</>
   case 17:return <><ul><li>Transport $10</li>{count>0&&<li>Coffee × {count} · ${count*5}</li>}</ul>{more('Add coffee')}<output>${(10+count*5).toFixed(2)}</output></>
   case 18:return <><h3>SEA → PDX</h3>Gate B2 · Seat 14A{more('Board',1)}<output>{on?'Boarded':'Boarding'}</output></>
   case 19:return <><p>Sample fund · $200 target</p><progress value={100+count*10} max="200"/>{more('Invest $10',10)}<output>${(100+count*10).toFixed(2)}</output></>
   case 20:return <><p>North vs South · Simulated live match</p><output>{1+count} – 0</output>{more('Goal')}</>
   case 21:return <><h3>Sample phone</h3><details><summary>Specifications</summary>128 GB · 6 inch display</details></>
   case 22:return <Music paused={paused}/>
   case 23:case 25:return <form onSubmit={e=>{e.preventDefault();if(value.trim()){save([...items,value]);type('')}}}>
    <label>{n===23?'Note':'Reminder'}<input value={value} onChange={e=>type(e.target.value)}/></label>
    <button>{n===23?'Add note':'Add reminder'}</button>
    <ul>{items.map((s,i)=><li key={i}>{n===25&&<input aria-label={'Finish '+s} type="checkbox"/>}{s}</li>)}</ul></form>
   case 24:return <><Face i={0}/><h3>Mina · Designer</h3>{more('Show contact')}{on&&<p>mina@example.test</p>}</>
   case 26:return <><strong>Daily review</strong><time>{['09:00','09:15','09:30','09:45'][count]}</time>{more('Snooze',3)}</>
   case 27:return <><output>{10+count} : {8+items.length}</output>{more('Home point')}<button onClick={()=>save([...items,1])}>Away point</button></>
   case 28:return <><p role="status">Sample sign-in · Unknown device</p>{more('Acknowledge',1)}<output>{on?'Reviewed':'Needs review'}</output></>
   case 29:return <>{['Milk','Tea'].map(x=><label key={x}><input type="checkbox" onChange={e=>set(count+(e.target.checked?1:-1))}/>{x}</label>)}<output>{count} purchased</output></>
   case 30:return <><p>Rest since 23:00</p><meter value={7+count} max="12"/>{more('Log hour',5)}<output>{7+count} hours</output></>
   case 31:return <><p>6 GB used</p>{more('Breakdown')}{on&&<ul><li>Images · 3 GB</li><li>Other · 3 GB</li></ul>}</>
   case 32:return <><progress value={6-count*2} max="10"/><output>{6-count*2} GB used</output>{more('Free space',3)}</>
   case 33:return <Study paused={paused}/>
   case 34:return <><p>VPN simulation · No system changes</p>{more(on?'Disconnect':'Connect')}<output>{on?'Connected locally':'Disconnected'}</output></>
   case 35:return <><div className="water"><i style={{height:count*12.5+'%'}}/></div>{more('Drink',8)}<output>{count*250} ml</output></>
   case 36:return <><p>Portland · Cloudy</p><output>{on?'68 °F':'20 °C'}</output>{more(on?'Celsius':'Fahrenheit')}</>
   case 37:return <><p>{Array.from('MTWTFSS').map((d,i)=><span key={i}>{d}{i<count+3?'✓':'○'} </span>)}</p>{more('Complete day',4)}<output>{count+3} of 7</output></>
   case 38:case 41:return <Tasks board={n===38}/>
   case 39:return <><b className="initials">MS</b>{more('Change presence')}<output>{on?'Away':'Here'}</output></>
   case 40:return <><div role="group" aria-label="Editor tools">{['Select','Comment'].map(x=><button key={x} aria-pressed={x===value} onClick={()=>type(x)}>{x}</button>)}</div><hr/>{faces()}<output>{value||'Select'} mode</output></>
   case 42:return <><svg viewBox="0 0 80 80" width="96" aria-hidden="true"><path d="M12 4H50L68 22V76H12Z" fill={on?'#235678':'#266752'}/><text x="20" y="50" fill="white">{on?'{}':'T'}</text></svg>{more('Change file')}<output>{on?'JSON · data.json':'Text · note.txt'}</output></>
   case 43:case 44:case 45:return <Poll n={n}/>
   case 46:return <>{[['Audit',2+count],['Exports',3]].sort((a,b)=>b[1]-a[1]).map(([name,v])=><div key={name}>{name} · {v}{name==='Audit'&&more('Vote Audit',1)}</div>)}</>
   case 47:return <>{on?<b className="initials">MS</b>:<Face i={0}/>}{more('Use fallback')}</>
   case 48:return <>{faces(4)}{more('Expand team')}{on&&<p>{names.join(', ')}</p>}</>
   case 50:return <>{faces(2)}<blockquote key={count}>{on?'More clarity · Ben':'Faster setup · Mina'}</blockquote>{more('Next quote')}</>
   case 51:return <>{faces(on?4:2)}{more('View all')}<output>{on?'4 members':'2 more'}</output></>
   case 52:return <ul><li><details><summary>Open folder</summary><ul><li>report.csv</li><li>notes.txt</li></ul></details></li></ul>
   case 54:case 58:return <><div className={'ticker t'+n+(on?' going':'')}><div>{[0,1].map(i=><span key={i} aria-hidden={!!i}>Usage · Access · Billing · </span>)}</div></div>{more(on?'Stop ticker':'Run ticker')}<output>{on?'Running':'Ready'}</output></>
   case 56:return <><pre>$ count profiles{value}</pre><button onClick={()=>type('\n'+names.length+' profiles')}>Run sample</button></>
   case 57:return <><div className="theme-card" style={{background:on?'#112436':'#eff4fa',color:on?'white':'#112436'}}>{on?'Night':'Day'}</div>{more('Switch theme')}</>
  }
 }
 return <div className={'widget-study w'+n+(paused||hidden||reduce?' still':'')}>
  <small>Local simulation · {specs[n-1].effect}</small>{render()}
 </div>
}
