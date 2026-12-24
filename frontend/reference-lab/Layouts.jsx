import React,{useRef,useState,useId} from 'react'
import {NAV_ITEMS} from '../src/utils/navigation'
import Icon from '../src/components/Icon'
import './layouts.css'

function Workspace({item}){
 const [current,go]=useState('Dashboard')
 const [compact,collapse]=useState(false)
 const [viewer,restrict]=useState(false)
 const [failed,fail]=useState(false)
 const drawer=useRef(null)
 const title=useRef(null)
 const uid=useId()
 const top=item.id==='F3.1'
 const shell=item.id==='F4.1'
 function visit(label){
   drawer.current.close()
   go(label)
   fail(false)
   title.current.focus()
 }
 const links=()=> <nav aria-label="Sample pages">
   {NAV_ITEMS.slice(0,viewer?3:5).map(({label,icon})=>
     <button key={label} aria-label={label} title={label} aria-current={current===label?'page':undefined}
       onClick={()=>visit(label)}><Icon name={icon} size={16}/><span>{label}</span></button>)}
 </nav>
 return <section className={'layout '+(top?'horizontal':'rail')+(compact?' compact':'')}>
   <div className="layout-top">
     <b>Harbor</b>
     {top&&<div className="wide">{links()}</div>}
     <button className="narrow" aria-controls={uid} onClick={()=>drawer.current.showModal()}>Menu</button>
   </div>
   <dialog ref={drawer} id={uid} aria-label="Sample navigation">
     <button onClick={()=>drawer.current.close()}>Close</button>
     {links()}
   </dialog>
   <div className="workspace-body">
     {!top&&<div className="wide">
       <button aria-label={compact?'Expand rail':'Collapse rail'} aria-pressed={compact}
         onClick={()=>collapse(!compact)}>{compact?'→':'← Collapse'}</button>
       {links()}
     </div>}
     <div className="workspace-content">
       <h2 ref={title} tabIndex={-1}>{current}</h2>
       {shell?failed?<div role="alert">Page unavailable <button onClick={()=>fail(false)}>Retry</button></div>
         :<><p>Preview · {current}</p><button onClick={()=>fail(true)}>Simulate failure</button></>
         :<label><input type="checkbox" checked={viewer} onChange={e=>{
           restrict(e.target.checked)
           if(['Billing','Branding'].includes(current))go('Dashboard')
         }}/> Viewer access</label>}
     </div>
   </div>
 </section>
}

function Trail(){
 const names=['Workspace','Roles','Reviewer']
 const [depth,set]=useState(2)
 return <section className="layout">
   <nav aria-label="Breadcrumb"><ol>{names.slice(0,depth+1).map((name,i)=>
     <li key={name}>{i>0&&<span aria-hidden="true">/ </span>}
       {depth===i?<span aria-current="page">{name}</span>:<button onClick={()=>set(i)}>{name}</button>}
     </li>)}</ol></nav>
   <h2>{names[depth]}</h2>
   {depth<2?<button onClick={()=>set(depth+1)}>Open {names[depth+1]}</button>:<p>Read members and roles</p>}
 </section>
}

function Split(){
 const [preview,set]=useState(false)
 return <section className="layout split">
   <div><small>Harbor · Access reviews</small>
     <h2>Who can change your workspace?</h2>
     <p>Check roles before inviting teammates.</p>
     <button onClick={()=>set(!preview)} aria-expanded={preview}>{preview?'Close review':'Review permissions'}</button>
     {preview&&<p role="status">Viewer · Read only. Manager · Edit team and branding.</p>}
   </div>
   <div aria-hidden="true" className="ledger">{['Members','Roles','Branding'].map((label,i)=>
    <p key={label}>{label} <strong>{preview&&i===2?'—':'✓'}</strong></p>)}</div>
 </section>
}

function Overview(){
 const [week,toggle]=useState(false)
 return <section className="layout overview">
   <section><h2>API requests</h2><b>{week?'14,600':'2,100'}</b></section>
   <section><h3>Seats</h3>7 of 12</section>
   <section><h3>Roles</h3>4</section>
   <section><h3>Changes</h3>{week?'3 invitations and one role edit':'One role edit'}</section>
   <button aria-pressed={week} onClick={()=>toggle(!week)}>{week?'View today':'View week'}</button>
 </section>
}
export const layouts={'F3.1':Workspace,'F3.2':Workspace,'F3.3':Trail,'F4.1':Workspace,'F4.2':Split,'F4.3':Overview}
