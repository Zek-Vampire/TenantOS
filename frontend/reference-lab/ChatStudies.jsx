import React,{useState,useRef,useEffect} from 'react'
import {renderer} from './filters.js'
import './chat.css'

function Templates({instructions}){
 const [entries,add]=useState(['Review access','Summarize usage'])
 const [query,search]=useState('')
 const [draft,type]=useState('')
 const [enabled,set]=useState([])
 const dialog=useRef()
 return <><button onClick={()=>dialog.current.showModal()}>Browse {instructions?'instructions':'prompts'}</button>
  <dialog ref={dialog} aria-label="Saved text">
   <label>Search<input type="search" value={query} onChange={e=>search(e.target.value)}/></label>
   {entries.filter(s=>s.toLowerCase().includes(query.toLowerCase())).map((entry,i)=>instructions?
    <label key={entry}><input type="checkbox" checked={enabled.includes(entry)} onChange={e=>set(e.target.checked?[...enabled,entry]:enabled.filter(s=>s!==entry))}/>{entry}</label>:
    <button key={entry} onClick={()=>{type(entry);dialog.current.close()}}>{entry}</button>)}
   <button onClick={()=>dialog.current.close()}>Close list</button>
  </dialog>
  <label>Draft<textarea value={draft} onChange={e=>type(e.target.value)}/></label>
  <button disabled={!draft.trim()||entries.includes(draft.trim())} onClick={()=>{add([...entries,draft.trim()]);type('')}}>Save locally</button>
  <output>{instructions?enabled.join(', '):entries.length+' saved prompts'}</output></>
}

function Warp({still}){
 const ref=useRef(),gpu=useRef()
 const [active,set]=useState(false)
 useEffect(()=>{
  const engine=renderer(ref.current)
  gpu.current=engine
  if(!engine)return
  engine.paint(9,0,320,160)
  return ()=>engine.dispose()
 },[])
 useEffect(()=>{
  const engine=gpu.current
  if(!engine)return
  const timer=active&&!still?setInterval(()=>{if(!document.hidden)engine.paint(9,performance.now()/3000,320,160)},50):null
  return ()=>clearInterval(timer)
 },[active,still])
 return <><canvas width="640" height="320" ref={ref} aria-label="Warp preview"/>
  <button disabled={still} onClick={()=>set(!active)}>{active?'Stop warp':'Start warp'}</button>{still&&<output>Static avatar</output>}</>
}

function Transcript({history}){
 const [messages,post]=useState(history?Array.from({length:8},(_,i)=>'Local entry '+(i+1)):[])
 const [text,set]=useState('')
 const view=useRef()
 const stick=useRef(true)
 useEffect(()=>{
  const el=view.current
  if(stick.current)el.scrollTop=el.scrollHeight
 },[messages])
 return <><div ref={view} className="transcript" role="log" tabIndex={0} aria-label="Local conversation" onScroll={e=>{
   const el=e.target
   stick.current=el.scrollHeight-el.clientHeight-el.scrollTop<12
  }}>{messages.map((s,i)=><p className="bubble" key={i}>{s}</p>)}</div>
  <form onSubmit={e=>{e.preventDefault();if(text.trim()){post([...messages,text]);set('')}}}>
   <label>Message<input value={text} onChange={e=>set(e.target.value)}/></label>
   <button>Post locally</button>
  </form></>
}

function Stream(){
 const [text,set]=useState('')
 const [state,report]=useState('')
 const reader=useRef()
 useEffect(()=>()=>{reader.current?.cancel();reader.current=null},[])
 async function read(file){
  reader.current?.cancel()
  reader.current=null
  set('')
  if(!file||file.type!=='text/plain'||file.size>64000)return report('Choose text up to 64 KB')
  const handle=file.stream().pipeThrough(new TextDecoderStream()).getReader()
  reader.current=handle
  report('Reading local bytes')
  try{
   while(true){
    const chunk=await handle.read()
    if(reader.current!==handle)return
    if(chunk.done)break
    set(s=>s+chunk.value)
   }
   report('Read '+file.size+' bytes')
  }catch{if(reader.current===handle)report('Read failed')}
  finally{if(reader.current===handle)reader.current=null;handle.releaseLock()}
 }
 return <><label>Local text stream<input type="file" accept=".txt" onChange={e=>read(e.target.files[0])}/></label>
  <output>{state}</output><pre>{text}</pre></>
}

export default function ChatStudies({item,paused,reduce}){
 const n=Number(item.id.slice(-3))
 const [value,type]=useState('')
 const [answer,set]=useState('')
 const [mode,choose]=useState('npm')
 const command=mode==='npm'?'npm run build':mode+' build'
 function render(){
  if(n<=2)return <Templates instructions={n===2}/>
  if(n===3)return <Warp still={paused||reduce}/>
  if(n===4)return <><div className="suggestion"><b>Trim extra spaces</b><label>Suggested title<input value={value} onChange={e=>type(e.target.value)}/></label>
   <progress max="2" value={answer.startsWith('Saved')?2:value.trim()?1:0}/></div>
   <button onClick={()=>set(value.trim()?'Saved locally · '+value.trim():'Title required')}>Apply suggestion</button>
   <output>{answer}</output></>
  if(n===5)return <><label>Speech<input value={value} onChange={e=>type(e.target.value)}/></label>
   <p className="bubble">{value}<svg width="22" height="14" aria-hidden="true"><path fill="#164866" d="M0 0H22L3 14Z"/></svg></p></>
  if(n===6)return <><label>Package manager<select value={mode} onChange={e=>{choose(e.target.value);set('')}}><option>npm</option><option>pnpm</option><option>yarn</option></select></label>
   <pre key={mode}>{command}</pre><button onClick={async()=>{try{await navigator.clipboard.writeText(command);set('Copied')}catch{set('Select the command manually')}}}>Copy command</button>
   <output>{answer}</output></>
  if(n===7)return <><label>Local input<input value={value} onChange={e=>type(e.target.value)}/></label>
    {['Uppercase','Length'].map(action=><button key={action} onClick={()=>set('$ '+action+'\n'+(action==='Length'?Array.from(value).length:value.toUpperCase()))}>{action}</button>)}
    <pre key={answer}>{answer}</pre></>
  if(n===8||n===9)return <Transcript history={n===8}/>
  if(n===10)return <Stream/>
  if(n===11)return <><p>Access report prepared</p><button aria-pressed={!!value} onClick={()=>type(value?'':'Helpful')}>Helpful</button>
   <output key={value}>{value?'1 reaction':'No reactions'}</output></>
  return <><label>Local text<textarea value={value} onChange={e=>type(e.target.value)}/></label>
   <button onClick={()=>set(value)}>Analyze locally</button>
   {answer&&<section className="analysis-result" key={answer}><h3>Local calculation</h3>
    <output>{answer.trim().split(/\s+/).filter(Boolean).length} words · {Array.from(answer).length} characters</output></section>}</>
 }
 return <div className={'chat-study chat-'+n+(reduce||paused?' static':'')}>
  <small>Local only · no model or remote tools</small>{render()}
 </div>
}
