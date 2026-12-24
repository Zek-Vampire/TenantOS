import React,{useState,useRef} from 'react'

const roles=['Viewer','Editor','Owner']
function Role({value,onChange}){
 return <label>Access level<select value={value} onChange={e=>onChange(e.target.value)}>
  {roles.map(r=><option key={r}>{r}</option>)}</select></label>
}

function FindRole(){
 const [query,set]=useState('')
 const [open,show]=useState(false)
 const [index,focus]=useState(0)
 const [role,choose]=useState('')
 const options=roles.filter(name=>name.toLowerCase().includes(query.toLowerCase()))
 function pick(name){set(name);choose(name);show(false);focus(0)}
 return <><label>Find a role<input role="combobox" aria-autocomplete="list" aria-controls="roles" aria-expanded={open}
   aria-activedescendant={open&&options[index]?'r'+index:undefined}
   value={query} onBlur={()=>show(false)} onFocus={()=>show(true)}
   onChange={e=>{set(e.target.value);choose('');show(true);focus(0)}}
   onKeyDown={e=>{
    if(e.key==='Escape'){e.stopPropagation();show(false)}
    if(e.key==='Enter'&&open&&options[index])pick(options[index])
    if(['ArrowUp','ArrowDown'].includes(e.key)&&options.length){
     e.preventDefault()
     focus(open?(index+(e.key==='ArrowDown'?1:-1)+options.length)%options.length:0)
     show(true)
    }
   }}/></label>
   <ul id="roles" hidden={!open} aria-label="Roles" role="listbox">{options.map((name,i)=>
    <li role="option" key={name} id={'r'+i} aria-selected={i===index}
     onMouseDown={e=>e.preventDefault()} onClick={()=>pick(name)}>{name}</li>)}</ul>
   <output>{role||(options.length?'Choose a role':'No matching roles')}</output></>
}

function Domain(){
 const [email,set]=useState('')
 const ref=useRef()
 const suggestion=email.includes('@')&&'example.org'.startsWith(email.split('@')[1])?email.split('@')[0]+'@example.org':''
 return <><label>Contact email<input ref={ref} type="email" value={email} onChange={e=>set(e.target.value)}/></label>
  {suggestion&&suggestion!==email&&<button onClick={()=>{set(suggestion);ref.current.focus()}}>Use {suggestion}</button>}
  <output>{email}</output></>
}

function Window(){
 const [start,from]=useState('')
 const [end,to]=useState('')
 const invalid=start&&end&&end<start
 return <><label>Access begins<input type="date" value={start} onChange={e=>from(e.target.value)}/></label>
  <label>Expires on<input type="date" min={start} aria-invalid={Boolean(invalid)} aria-describedby={invalid?'date-error':undefined} value={end} onChange={e=>to(e.target.value)}/></label>
  {invalid?<p id="date-error" role="alert">Expiry precedes start.</p>:<output>{!start?'Choose start':!end?'No expiry':(Date.parse(end)-Date.parse(start))/86400000+1+' calendar days'}</output>}</>
}

function Group({multiple}){
 const [values,set]=useState([])
 return <><fieldset><legend>{multiple?'Notify me about':'Digest frequency'}</legend>
 {(multiple?['Invites','Role changes']:['Daily','Weekly']).map(name=><label key={name}>
  <input type={multiple?'checkbox':'radio'} name="digest" checked={values.includes(name)}
   onChange={e=>set(!multiple?[name]:e.target.checked?[...values,name]:values.filter(n=>n!==name))}/>{name}</label>)}
 </fieldset><output>{values.join(', ')||'None'}</output></>
}

function Invite(){
 const [email,set]=useState('')
 const [role,choose]=useState('Viewer')
 const [step,go]=useState(0)
 if(step===3)return <output>Preview complete. No invite sent.</output>
 return <form onSubmit={e=>{e.preventDefault();go(step+1)}}>
  <h3 aria-live="polite">Step {step+1} of 3 · {['Contact','Permissions','Review'][step]}</h3>
  {!step?<label>Invite email<input type="email" required value={email} onChange={e=>set(e.target.value)}/></label>:
   step===1?<Role value={role} onChange={choose}/>:<p>{email} · {role}</p>}
  {step>0&&<button type="button" onClick={()=>go(step-1)}>Back</button>}
  <button type="submit">{step===2?'Confirm preview':'Continue'}</button>
 </form>
}

export default function AccessForms({id}){
 const [value,set]=useState(id==='FX02-01'?'Viewer':'')
 switch(id){
  case 'FX02-01':return <><Role value={value} onChange={set}/><output>{value==='Viewer'?'Read only':value==='Editor'?'Edit content':'Manage workspace'}</output></>
  case 'FX02-02':return <FindRole/>
  case 'FX02-03':return <Domain/>
  case 'FX02-04':return <><label>Review date<input type="date" value={value} onChange={e=>set(e.target.value)}/></label>
    <output>{value?new Date(value).toLocaleDateString('en-GB',{dateStyle:'full',timeZone:'UTC'}):'Unscheduled'}</output></>
  case 'FX02-05':return <Window/>
  case 'FX02-06':return <Group multiple/>
  case 'FX02-07':return <Group/>
  case 'FX02-09':return <Invite/>
 }
}
