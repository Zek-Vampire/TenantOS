import React,{useState,useRef} from 'react'

function Directory(){
 const [open,set]=useState(false)
 const [view,go]=useState('Overview')
 const target=useRef()
 function close(){set(false);target.current.focus()}
 return <nav aria-label="Directory" onKeyDown={e=>{if(e.key==='Escape')close()}}>
  <button ref={target} aria-expanded={open} onClick={()=>set(!open)}>Explore workspace</button>
  {open&&<div className="directory">{Object.entries({People:['Members','Roles'],Operations:['Invoices','Usage']}).map(([title,items])=>
   <section key={title}><h3>{title}</h3>{items.map(name=><button key={name} onClick={()=>{go(name);close()}}>{name}</button>)}</section>)}</div>}
  <output>{view}</output>
 </nav>
}

function Setup(){
 const steps=['Workspace','Permissions','Review']
 const [current,set]=useState(0)
 return <><ol>{steps.map((step,i)=><li key={step} aria-current={i===current?'step':undefined}>{step} · {i<current?'Complete':i===current?'Current':'Upcoming'}</li>)}</ol>
  <output>{['Check workspace name','Confirm member access','Ready for review'][current]}</output>
  <button disabled={!current} onClick={()=>set(current-1)}>Back</button>
  <button disabled={current===2} onClick={()=>set(current+1)}>Next step</button></>
}

function Pages(){
 const [index,set]=useState(0)
 const records=['Alex','Bilal','Carmen','Deepa','Eli']
 return <><ul>{records.slice(index*2,index*2+2).map(name=><li key={name}>{name}</li>)}</ul>
  <nav aria-label="Member pages"><button disabled={!index} onClick={()=>set(index-1)}>Previous</button>
  {[0,1,2].map(n=><button aria-current={index===n?'page':undefined} key={n} onClick={()=>set(n)}>{n+1}</button>)}
  <button disabled={index===2} onClick={()=>set(index+1)}>Next</button></nav>
  <output>Page {index+1} of 3</output></>
}

function Trail(){
 const names=['Home','Team','Roles']
 const [level,set]=useState(2)
 return <><nav aria-label="Breadcrumb"><ol>{names.slice(0,level+1).map((name,i)=>
  <li key={name}>{i===level?<span aria-current="page">{name}</span>:<button onClick={()=>set(i)}>{name}</button>}</li>)}</ol></nav>
  <output>{names[level]}</output>{level<2&&<button onClick={()=>set(level+1)}>Open {names[level+1]}</button>}</>
}

function Switcher(){
 const [workspace,set]=useState('Atlas')
 const [pending,choose]=useState('Atlas')
 return <><label>Preview workspace<select value={pending} onChange={e=>choose(e.target.value)}><option>Atlas</option><option>North</option></select></label>
  <button disabled={pending===workspace} onClick={()=>set(pending)}>Switch preview</button>
  <output>{workspace} · {workspace==='Atlas'?'Owner':'Viewer'}</output>
  <label>Local search<input type="search" key={workspace}/></label>
  <small>Sample data only. No session changes.</small></>
}

const views={'FX01-01':Directory,'FX01-04':Setup,'FX01-05':Pages,'FX01-06':Trail,'FX01-07':Switcher}
export default function WorkspaceNav({id}){
 const View=views[id]
 return <div className="workspace-nav"><View/></div>
}
