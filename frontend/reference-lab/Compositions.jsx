import React,{useRef,useState,useEffect} from 'react'
import {Viewport} from './Viewport.jsx'
import './compositions.css'

function model({T,scene}){
 const body=new T.Mesh(new T.BoxGeometry(2.7,1.72,.38),new T.MeshPhysicalMaterial({color:0x2f737b,clearcoat:.65,metalness:.35,roughness:.25}))
 const dial=new T.Mesh(new T.CylinderGeometry(.47,.47,.3,48),new T.MeshStandardMaterial({color:0xf4b169}))
 dial.rotation.x=Math.PI/2;dial.position.set(.6,0,.26)
 body.add(dial)
 for(let i=0;i<4;i++){
  const bar=new T.Mesh(new T.BoxGeometry(.1,.6,.09),new T.MeshStandardMaterial({color:0xbdeee8}))
  bar.position.set(-1+.19*i,0,.22)
  body.add(bar)
 }
 scene.add(body)
 return {update:t=>{body.rotation.y=-.55+1.3*t;body.position.y=.18*Math.sin(t*Math.PI);dial.rotation.y=t*2}}
}

function Product({still}){
 const [p,set]=useState(0)
 const ref=useRef()
 return <>
  <div className="cinema" tabIndex={0} role="region" aria-label="Scroll product story"
    onScroll={e=>set(e.target.scrollTop/(e.target.scrollHeight-e.target.clientHeight))}>
   <div className="product-shot">
    <small>FIELD NOTES / 01</small>
    <h2>Sound at hand.</h2>
    <Viewport fallback={<g><rect x="36" y="28" width="168" height="84" rx="14" fill="#224259"/>
      <circle cx="78" cy="70" r="30" fill="#142532"/><circle cx="164" cy="70" r="18" fill="#f4bc6a"/>
      <path d="M164 54v9M52 28L95 4" stroke="currentColor" strokeWidth="3"/></g>} n={1} build={model} label="Portable receiver" t={still?.35:p}/>
    <p>{p<.5?'A tactile pocket receiver':'Four presets · One dial'}</p>
   </div>
  </div>
  <button onClick={()=>ref.current.showModal()}>View specifications</button>
  <div className="scene-grid"><section>Aluminium enclosure</section><section>Analog tuning</section><section>All-day power</section></div>
  <dialog ref={ref} aria-label="Specifications"><h3>Receiver details</h3><p>118 × 74 × 18 mm · 180 g</p><button onClick={()=>ref.current.close()}>Close details</button></dialog>
 </>
}

function Marketing(){
 const [index,set]=useState(0)
 const [running,toggle]=useState(false)
 return <><h2 className="headline">Access, in one place.</h2>
  <div className="scene-grid">
   <section><b>Workspace roles</b><p>Review permissions by team.</p></section>
   <section><b>Integrations</b><svg viewBox="0 0 180 60" aria-hidden="true">
    <path pathLength="100" d="M20 30 Q90 -12 160 30" stroke="currentColor" strokeWidth="3" fill="none"/>
    {[20,160].map(x=><circle key={x} cx={x} cy="30" r="10" fill="currentColor"/>)}</svg></section>
   <section><h3 key={index}>{['Invite teammates','Inspect activity','Manage billing'][index]}</h3>
    <button onClick={()=>set((index+1)%3)}>Next feature</button></section>
  </div>
  <div className={'brand-strip'+(running?' moving':'')}><div>{[0,1].map(i=><span key={i} aria-hidden={!!i}>◇ Lark　◉ Atlas　△ Cedar　✦ Grain　</span>)}</div></div>
  <button aria-pressed={running} onClick={()=>toggle(!running)}>Partner showcase</button>
 </>
}

function Workspace(){
 const [messages,record]=useState([])
 const [prompt,type]=useState('')
 const [files,attach]=useState([])
 const [busy,wait]=useState(false)
 const [status,say]=useState('')
 const [alerts,toggle]=useState(true)
 const field=useRef(),history=useRef(),pending=useRef()
 const stick=useRef(true)
 useEffect(()=>()=>{pending.current?.abort();pending.current=null},[])
 useEffect(()=>{if(stick.current)history.current.scrollTop=history.current.scrollHeight},[messages])
 async function submit(e){
  e.preventDefault()
  if(pending.current||!prompt.trim())return
  const request=new AbortController()
  pending.current=request
  wait(true);say('Reading local guide')
  const entry={prompt,files,body:''}
  record(old=>[...old,entry])
  field.current.focus()
  try{
   const response=await fetch(new URL('./guide.txt',import.meta.url),{signal:request.signal,cache:'no-store'})
   if(!response.ok||!response.body)throw Error('Unavailable')
   const stream=response.body.pipeThrough(new TextDecoderStream()).getReader()
   let body=''
   while(true){
    const {value,done}=await stream.read()
    if(request!==pending.current)return
    if(done)break
    body+=value
    record(old=>[...old.slice(0,-1),{...entry,body}])
   }
   if(!body.trim())throw Error('Empty response')
   say('Local guide received');type('');attach([])
  }catch{
   if(request===pending.current)say(request.signal.aborted?'Cancelled':'Guide unavailable. Retry with the retained draft.')
  }finally{
   if(request===pending.current){pending.current=null;wait(false)}
  }
 }
 return <>
  <p>Guide reader · local text response, no model. Files stay on this device.</p>
  <label><input type="checkbox" checked={alerts} onChange={()=>toggle(!alerts)}/> Announce updates</label>
  <div className="guide-log" aria-label="Guide history" role="region" tabIndex={0} ref={history} onScroll={e=>{
   const el=e.target;stick.current=el.scrollHeight-el.scrollTop-el.clientHeight<25
  }}>
   {messages.map((m,i)=><section key={i}><strong>{m.prompt}</strong><small>{m.files.join(', ')}</small><p>{m.body}</p></section>)}
  </div>
  <form onSubmit={submit}>
   <label>Question<textarea ref={field} value={prompt} readOnly={busy} onChange={e=>type(e.target.value)}/></label>
   <label>Local attachments<input type="file" multiple disabled={busy} onChange={e=>{
    attach(Array.from(e.target.files,f=>f.name));e.target.value=''
   }}/></label>
   {files.map((name,i)=><button key={i} type="button" disabled={busy} onClick={()=>attach(files.filter((_,j)=>j!==i))}>Remove {name}</button>)}
   <button disabled={busy||!prompt.trim()}>Read guide</button>
   {busy&&<><progress aria-label="Reading"/><button type="button" onClick={()=>{pending.current?.abort();field.current.focus()}}>Cancel read</button></>}
  </form>
  <div aria-live={alerts?'polite':'off'}>{status}</div>
 </>
}

function Portfolio({still}){
 const [p,set]=useState(0)
 const ref=useRef()
 const titles=['Ridgeline','Tide pools','Nightfall']
 return <>
  <nav aria-label="Selected projects">{titles.map((name,i)=><button key={name} onClick={()=>{
   const el=ref.current
   el.scrollTop=(el.scrollHeight-el.clientHeight)*i/2
   el.focus()
  }}>{name}</button>)}</nav>
  <div className="portfolio-story" role="region" aria-label="Project sequence" tabIndex={0} ref={ref} onScroll={e=>set(e.target.scrollTop/(e.target.scrollHeight-e.target.clientHeight))}>
   {titles.map((name,i)=><figure key={name}>
    <svg viewBox="0 0 300 150" role="img" aria-label={name+' study'}>
     <rect width="300" height="150" fill={['#2e6779','#19796d','#383461'][i]}/>
     <circle cx={still?150:60+180*p} cy={42+i*20} r={30+i*4} fill="#ffcd86"/>
     <path d={'M0 126L80 '+(42+i*35)+'L160 124L260 75L300 90V150H0Z'} fill="#0b2336"/>
    </svg><figcaption>0{i+1} / {name}</figcaption></figure>)}
  </div>
  <div className="scene-grid">{titles.map((title,i)=><section key={title}>{title} · {['Print','Digital','Exhibition'][i]}</section>)}</div>
 </>
}
export default function Compositions({item,paused,reduce}){
 const View={RX1:Product,RX2:Marketing,RX3:Workspace,RX4:Portfolio}[item.id]
 return <div className={'composition'+(reduce||paused?' static':'')}><View still={paused||reduce}/></div>
}
