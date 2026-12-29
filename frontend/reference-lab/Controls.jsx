import QuickJump from '../src/components/QuickJump.jsx'
import React,{useEffect,useRef,useState} from 'react'
const people=['Ada','Ben','Chidi','Dana']
function Upload({paused,item}){
 const queue=item.id==='FX09-04'
 const [dragging,highlight]=useState(false)
 const depth=useRef(0)
 const [files,set]=useState([])
 const [error,fail]=useState('')
 const [simulate,reject]=useState(false)
 const urls=useRef(new Set())
 useEffect(()=>{
   const owned=urls.current
   function prevent(e){e.preventDefault()}
   window.addEventListener('drop',prevent)
   window.addEventListener('dragover',prevent)
   return ()=>{
     owned.forEach(url=>URL.revokeObjectURL(url))
     window.removeEventListener('drop',prevent)
     window.removeEventListener('dragover',prevent)
   }
 },[])
 const running=files.some(f=>['Processing','Queued'].includes(f.state))
 useEffect(()=>{
   if(!running||paused)return
   const handle=setInterval(()=>set(rows=>rows.map((f,index)=>{
     if(f.state==='Queued'&&!rows.some(r=>r.state==='Processing')&&index===rows.findIndex(r=>r.state==='Queued')){
       return {...f,state:'Processing'}
     }
     if(f.state!=='Processing')return f
     const value=f.value+10
     return {...f,value,state:value===100?'Done':simulate&&value===50?'Failed':f.state}
   })),120)
   return ()=>clearInterval(handle)
 },[running,paused,simulate])
 function add(list){
   const batch=Array.from(list)
   if(files.length+batch.length>4||batch.some(f=>!f.size||f.size>2000000||!['image/png','image/jpeg','application/pdf'].includes(f.type))){
     fail('Select up to four nonempty PNG, JPEG or PDF files, 2 MB each.')
     return
   }
   fail('')
   const entries=batch.map(file=>{
     const url=file.type.startsWith('image/')?URL.createObjectURL(file):null
     if(url)urls.current.add(url)
     return {file,url,id:crypto.randomUUID(),state:queue?'Queued':'Processing',value:0}
   })
   set(rows=>[...rows,...entries])
 }
 function change(row,remove=false){
   if(remove&&row.url){URL.revokeObjectURL(row.url);urls.current.delete(row.url)}
   set(rows=>remove?rows.filter(f=>row.id!==f.id):rows.map(f=>row.id===f.id?
     {...f,value:0,state:['Processing','Queued'].includes(row.state)?'Cancelled':queue?'Queued':'Processing'}:f))
 }
 return <section>
   {queue&&<p role="status">{files.filter(f=>f.state==='Done').length} of {files.length} complete · One at a time</p>}
   <label className="drop" data-active={dragging}
    onDragEnter={e=>{e.preventDefault();depth.current++;highlight(true)}}
    onDragLeave={()=>{depth.current=Math.max(0,depth.current-1);if(!depth.current)highlight(false)}}
    onDrop={e=>{e.preventDefault();depth.current=0;highlight(false);add(e.dataTransfer.files)}}
    onDragOver={e=>e.preventDefault()}>
    {dragging&&<strong>Release to add files</strong>}
    Drop or select up to four PNG, JPEG or PDF files · 2 MB each
    <input type="file" multiple accept=".pdf,image/png,image/jpeg" onChange={e=>{add(e.target.files);e.target.value=''}}/>
   </label>
   <label><input type="checkbox" checked={simulate} onChange={e=>reject(e.target.checked)}/>Simulate failure halfway</label>
   {error&&<p role="alert">{error}</p>}
   {files.map(f=><div key={f.id} className="row">
     {f.url&&<img alt="" width="48" src={f.url}/>}
     <span>{f.file.name} · {f.file.size} bytes</span>
     <progress aria-label={f.file.name} max="100" value={f.value}/>
     <output>{f.state}</output>
     {f.state!=='Done'&&<button onClick={()=>change(f)}>{['Processing','Queued'].includes(f.state)?'Cancel':'Retry'}</button>}
     <button aria-label={'Remove '+f.file.name} onClick={()=>change(f,true)}>Remove</button>
   </div>)}
 </section>
}

function Menu(){
 const [open,set]=useState(false)
 const [action,choose]=useState('')
 const trigger=useRef()
 const list=useRef()
 function close(){set(false);trigger.current.focus()}
 useEffect(()=>{
   if(!open)return
   list.current.querySelector('button').focus()
   const outside=e=>{if(!list.current?.contains(e.target)&&e.target!==trigger.current)set(false)}
   document.addEventListener('pointerdown',outside)
   return ()=>document.removeEventListener('pointerdown',outside)
 },[open])
 function keys(e){
   if(e.key==='Escape')return close()
   if(e.key==='Tab')return set(false)
   const items=[...list.current.querySelectorAll('button:enabled')]
   const i=items.indexOf(document.activeElement)
   const next={Home:0,End:items.length-1,ArrowDown:(i+1)%items.length,ArrowUp:(i+items.length-1)%items.length}[e.key]
   if(next!==undefined){e.preventDefault();items[next].focus()}
 }
 return <>
   <button ref={trigger} aria-haspopup="menu" aria-expanded={open} onClick={()=>set(!open)}>Actions</button>
   {open&&<div ref={list} role="menu" aria-label="Actions" onKeyDown={keys}>
     {['Read','Restricted','Archive'].map(item=><button key={item} disabled={item==='Restricted'} role="menuitem" tabIndex={-1} onClick={()=>{choose(item);close()}}>{item}</button>)}
   </div>}
   <output>{action}</output>
 </>
}

export function Tabs(){
 const [active,select]=useState(0)
 const [direction,move]=useState(1)
 function set(next){move(next>active?1:-1);select(next)}
 const names=['Overview','Members','Activity']
 return <>
  <div className="row" style={{'--tab':active}} role="tablist" aria-label="Workspace">
   {names.map((name,i)=><button key={i} id={'tab'+i} role="tab" tabIndex={i===active?0:-1} aria-controls={'panel'+i}
    aria-selected={active===i} onClick={()=>set(i)} onKeyDown={e=>{
     const next={Home:0,End:2,ArrowLeft:(i+2)%3,ArrowRight:(i+1)%3}[e.key]
     if(next!==undefined){e.preventDefault();set(next);document.getElementById('tab'+next).focus()}
    }}>{name}</button>)}
  </div>
  {['Four active members',people.join(', '),'Ada invited Dana'].map((text,i)=>
   <section key={i} role="tabpanel" style={{'--from':direction*25+'px'}} id={'panel'+i} hidden={i!==active} aria-labelledby={'tab'+i} tabIndex={0}>{text}</section>)}
 </>
}

function Disclosure(){
 return <details><summary>Billing details</summary>Usage resets monthly.</details>
}

function Overlay({item}){
 const dialog=useRef()
 const [result,set]=useState('')
 const [query,filter]=useState('')
 const palette=item.title.toLowerCase()==='command palette'
 const drawer=/drawer/i.test(item.title)
 const confirm=/confirm/i.test(item.title)
 const commands=confirm?['Remove']:['Overview','Members','Billing']
 return <>
   <button onClick={()=>{filter('');dialog.current.showModal()}}>Open {item.title}</button>
   <dialog ref={dialog} className={drawer?'drawer':''} aria-labelledby="question">
     <h2 id="question">{confirm?'Remove the sample file?':item.title}</h2>
     <form method="dialog">
       <button>Cancel</button>
       {palette&&<label>Find command<input value={query} onChange={e=>filter(e.target.value)}/></label>}
       {commands.filter(c=>c.toLowerCase().includes(query.toLowerCase())).map(c=>
         <button key={c} onClick={()=>set(c)}>{c}</button>)}
     </form>
   </dialog>
   <output>{result}</output>
 </>
}

function Board(){
 const [items,set]=useState([{name:'Brief',owner:'Ada'},{name:'Mockup',owner:'Ben'},{name:'Review'}].map(row=>({...row,column:0})))
 const [message,say]=useState('')
 const titles=['Queue','In progress','Done']
 function move(name,column){
   if(!items.some(item=>item.name===name))return
   set(rows=>rows.map(row=>row.name===name?{...row,column}:row))
   say(name+' moved to '+titles[column])
 }
 return <>
   <div className="board">{titles.map((title,column)=>{
     const tasks=items.filter(row=>row.column===column)
     return <section key={title} onDragOver={e=>e.preventDefault()} onDrop={e=>{
       e.preventDefault()
       move(e.dataTransfer.getData('text/plain'),column)
     }}>
       <h2>{title} · {tasks.length}</h2>
       {tasks.map(({name,owner})=><div className="row" draggable key={name}
         onDragStart={e=>e.dataTransfer.setData('text/plain',name)}>
         <strong>{name}</strong><small>{owner||'Unassigned'}</small>
         {column!==1&&<button onClick={()=>move(name,1)}>Start {name}</button>}
         <button onClick={()=>move(name,column===2?0:2)}>{column===2?'Reopen':'Complete'} {name}</button>
       </div>)}
     </section>
   })}</div>
   <output>{message}</output>
 </>
}
export const controls={}
function register(component,...ids){for(const id of ids)controls[id]=component}
register(Upload,'F8.1','F8.2','F8.3','FX02-08','FX09-04')
register(Menu,'F7.2','FX07-06')
register(Tabs,'F7.3')
register(Disclosure,'F7.4')
register(Overlay,'F7.1','FX07-01','FX07-02','FX07-07','FX01-02')
register(Board,'F9.1','FX04-03')

function JumpDemo({paused}) {
 const [viewer,restrict]=useState(false)
 const [value,show]=useState('')
 const labels=viewer?['Overview','Members']:['Overview','Members','Billing']
 return <>
   <QuickJump disabled={paused} commands={labels.map(label=>({label,id:label}))} onSelect={item=>show(item.label)}/>
   <label><input type="checkbox" checked={viewer} onChange={e=>restrict(e.target.checked)}/> Viewer permissions</label>
   <output>{value}</output>
 </>
}
register(JumpDemo,'F3.4','FX01-03')
