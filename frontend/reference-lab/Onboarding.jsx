import React,{useState,useEffect,useRef} from 'react'
import {renderer} from './filters.js'
import './onboarding.css'

function Color(){
 const [hsl,set]=useState([180,50,40])
 const [hex,type]=useState('')
 const [h,s,l]=hsl
 const rgb=[0,8,4].map(n=>{
  const k=(n+h/30)%12
  return Math.round(255*(l/100-s/100*Math.min(l/100,1-l/100)*Math.max(-1,Math.min(k-3,9-k,1)))).toString(16).padStart(2,'0')
 }).join('')
 const invalid=hex&&!/^#[0-9a-f]{6}$/i.test(hex)
 function apply(value){
  type(value)
  if(!/^#[0-9a-f]{6}$/i.test(value))return
  const [r,g,b]=value.slice(1).match(/../g).map(x=>parseInt(x,16)/255)
  const max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min,L=(min+max)/2
  const H=!d?0:max===r?(g-b)/d:max===g?(b-r)/d+2:(r-g)/d+4
  set([(H*60+360)%360,d?100*d/(1-Math.abs(2*L-1)):0,L*100].map(Math.round))
 }
 return <>{['Hue','Saturation','Lightness'].map((name,i)=><label key={name}>{name}
   <input type="range" max={i?100:360} value={hsl[i]} onChange={e=>{type('');set(hsl.map((v,j)=>i===j?+e.target.value:v))}}/></label>)}
  <label>Hex<input value={hex||'#'+rgb} onChange={e=>apply(e.target.value)} aria-invalid={Boolean(invalid)}/></label>
  {invalid&&<p role="alert">Use # and six hex digits.</p>}
  <button onClick={()=>apply('#2755cc')}>Ocean blue</button>
  <div style={{height:42,background:!invalid&&hex||'#'+rgb}}/><output>{hex||'#'+rgb}</output></>
}

function Avatar({active}){
 const ref=useRef()
 const engine=useRef()
 useEffect(()=>{
  const gl=renderer(ref.current)
  engine.current=gl
  gl?.paint(9,.2,320,160)
  return ()=>gl?.dispose()
 },[])
 useEffect(()=>{
  if(!active)return
  const timer=setInterval(()=>{if(!document.hidden)engine.current?.paint(9,performance.now()/2000,320,160)},80)
  return ()=>clearInterval(timer)
 },[active])
 return <canvas width="640" height="320" ref={ref} aria-hidden="true"/>
}

function FileField({drop=false}){
 const [name,set]=useState('')
 const [over,hover]=useState(false)
 function add(f){
  hover(false)
  if(f)set(f.size<=64000&&f.type==='text/plain'?'▤ '+f.name:'Only text files up to 64 KB')
 }
 return <label className={drop?'drop '+(over?'over':''):''}
  onDragOver={e=>{e.preventDefault();hover(true)}} onDragLeave={()=>hover(false)}
  onDrop={e=>{e.preventDefault();add(e.dataTransfer.files[0])}}>
  Attach local text<input type="file" accept=".txt" onChange={e=>add(e.target.files[0])}/>
  <span role="status">{name}</span></label>
}

function Intro(){
 const ref=useRef()
 const [page,go]=useState(0)
 const [seen,set]=useState(()=>{try{return sessionStorage.getItem('lab.intro')==='seen'}catch{return false}})
 return <><button onClick={()=>{go(0);ref.current.showModal()}}>{seen?'Review introduction':'Start introduction'}</button>
  <dialog ref={ref} aria-label="Introduction" onClose={()=>{set(true);try{sessionStorage.setItem('lab.intro','seen')}catch{}}}>
   <p>{page?'2 of 2 · Manage access':'1 of 2 · Inspect usage'}</p>
   <button onClick={()=>page?ref.current.close():go(1)}>{page?'Done':'Next'}</button>
  </dialog></>
}

function Message({n,still}){
 const [value,set]=useState('')
 const [status,report]=useState('')
 const [busy,wait]=useState(false)
 const [open,expand]=useState(n!==17)
 const timer=useRef()
 useEffect(()=>()=>clearTimeout(timer.current),[])
 function submit(e){
  e.preventDefault()
  if(!value.trim()||busy)return
  wait(true)
  timer.current=setTimeout(()=>{report('Local preview · '+value);wait(false)},500)
 }
 return <form onSubmit={submit}>
  {n===13&&<Avatar active={!still&&busy}/>}
  {n===17&&<button type="button" aria-expanded={open} onClick={()=>expand(!open)}>Ask locally</button>}
  {open&&<>
   <label>Message<textarea value={value} disabled={busy} required rows="1" onChange={e=>{
    set(e.target.value)
    if(n===18){const el=e.target;el.style.height='auto';el.style.height=Math.min(180,el.scrollHeight+6)+'px'}
   }}/></label>
   {n!==18&&<FileField/>}
   <button disabled={!value.trim()||busy}>Preview message</button>
   {busy&&<progress aria-label="Preparing preview"/>}
   <output>{status}</output></>}
 </form>
}

export default function Onboarding({item,paused,reduce}){
 const n=Number(item.id.slice(-3))
 const [text,type]=useState('')
 const [step,go]=useState(0)
 const [flag,toggle]=useState(false)
 const [error,fail]=useState(false)
 const [busy,wait]=useState(false)
 const still=paused||reduce
 useEffect(()=>{
  if(!busy)return
  const timer=setTimeout(()=>wait(false),350)
  return ()=>clearTimeout(timer)
 },[busy,text])
 function content(){
  if(n===1)return <Color/>
  if([2,3,15,19].includes(n)){
   const Field=n===3?'textarea':'input'
   return <form onSubmit={e=>{e.preventDefault();fail(text.trim().length<2);toggle(text.trim().length>=2)}}>
    <label className={'control c-'+n}><Field placeholder=" " value={text} aria-invalid={error}
      aria-describedby="guide" onChange={e=>{type(e.target.value);fail(false);toggle(false)}}/>
     <span>{n===3?'Description':'Workspace name'}</span></label>
    <small id="guide" role={error?'alert':undefined}>{error?'Enter two or more characters.':'At least two characters.'}</small>
    <button>Validate</button>{flag&&<output>Accepted</output>}</form>
  }
  if(n===4)return <><label>Role<select onChange={e=>{type(e.target.value);wait(true)}}><option>Viewer</option><option>Owner</option></select></label>
   {busy?<progress aria-label="Updating"/>:<output key={text}>{text||'Viewer'}</output>}</>
  if(n===5)return <><button role="switch" aria-checked={flag} onClick={()=>toggle(!flag)}>Weekly report <i/></button><output>{flag?'Enabled':'Disabled'}</output></>
  if(n===6||n===7)return <div className="segment" role="group" aria-label={n===6?'Period':'Alignment'}>
   <i style={{transform:'translateX('+100*step+'%)'}}/>
   {(n===6?['Day','Week','Year']:['Left','Center','Right']).map((name,i)=><button key={name} aria-pressed={step===i} onClick={()=>go(i)}>{name}</button>)}</div>
  if(n===8)return <FileField drop/>
  if(n===10)return <Intro/>
  if(n===9||n===11||n===16)return <>
   {n===11&&<button aria-expanded={flag} onClick={()=>toggle(!flag)}>Configure workspace</button>}
   {(flag||n!==11)&&<form onSubmit={e=>{e.preventDefault();if(n===11&&!text.trim())return fail(true);go(step+1)}}>
    <progress max="3" value={step} aria-label="Progress"/>
    <section key={step} aria-live="polite">{['Start','Review','Confirm','Complete'][step]}</section>
    {n===16&&<ol aria-label="Publishing steps">{['Draft','Check','Publish','Published'].map((title,index)=>
      <li key={title} aria-current={index===step?'step':undefined}>{index<step?'✓ ':''}{index===step?<strong>{title}</strong>:title}</li>)}</ol>}
    {n===11&&step===0&&<label>Workspace<input value={text} onChange={e=>{type(e.target.value);fail(false)}}/></label>}
    {error&&<p role="alert">Name required</p>}
    {n===9&&[<label>Goal<select value={text} onChange={e=>type(e.target.value)}><option>Usage</option><option>Members</option></select></label>,
      <p>Explore {text||'Usage'} in your workspace.</p>,<ul><li>Check access</li><li>Invite collaborators</li></ul>][step]}
    {step>0&&<button type="button" onClick={()=>go(step-1)}>Previous</button>}
    {step<3&&<button>Continue</button>}
   </form>}
  </>
  if(n===12)return <><button aria-label="Add" aria-expanded={flag} onClick={()=>toggle(!flag)}>＋</button>
    {flag&&<section><button onClick={()=>type('New report')}>Create report</button><button onClick={()=>type('New list')}>Create list</button></section>}<output>{text}</output></>
  if(n===14)return <><Avatar active={busy&&!still}/><label>Search roles<input type="search" value={text} onChange={e=>{type(e.target.value);wait(true)}}/></label>
    <button onClick={()=>type('')}>Clear search</button>{busy?<progress aria-label="Searching"/>:<output>{['Owner','Editor','Viewer'].filter(x=>x.toLowerCase().includes(text.toLowerCase())).join(', ')||'No matches'}</output>}</>
  return <Message n={n} still={still}/>
 }
 return <div className={'intro-study'+(still?' static':'')}>{content()}</div>
}
