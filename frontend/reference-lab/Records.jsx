import React,{useState,useRef} from 'react'
import {orderMembers} from '../src/features/users/orderMembers'

const people=[{name:'Mina',role:'Owner',state:'Active'},{name:'Ben',role:'Viewer',state:'Invited'},{name:'Ravi',role:'Viewer',state:'Active'}]
const events=[
 {date:'2026-02-02',action:'Invite',actor:'Mina',detail:'Viewer invite created'},
 {date:'2026-02-05',action:'Join',actor:'Ravi',detail:'Invitation accepted'},
 {date:'2026-02-06',action:'Invite',actor:'Mina',detail:'Second invitation sent'}
]

function Tree(){
 const [open,set]=useState(false)
 const [active,focus]=useState(0)
 const nodes=useRef([])
 function move(i){
  const next=Math.min(open?2:0,Math.max(i,0))
  nodes.current[next]?.focus()
 }
 function props(i,name){
  return {role:'treeitem','aria-label':name,tabIndex:active===i?0:-1,ref:el=>nodes.current[i]=el,
    onFocus:e=>{e.stopPropagation();focus(i)},
    onClick:e=>{e.stopPropagation();move(i);if(!i)set(!open)},
    onKeyDown:e=>{
     e.stopPropagation()
     if(!['Home','End','Enter','ArrowRight','ArrowLeft','ArrowDown','ArrowUp'].includes(e.key))return
     e.preventDefault()
     switch(e.key){
      case 'Home':return move(0)
      case 'End':return move(2)
      case 'ArrowRight':if(!i)open?move(1):set(true);return
      case 'ArrowLeft':if(i)move(0);else set(false);return
      case 'Enter':if(!i)set(!open);return
      default:move(i+(e.key==='ArrowUp'?-1:1))
     }
    }}
 }
 return <><ul role="tree" aria-label="Workspace">
  <li {...props(0,'Team')} aria-expanded={open}>{open?'−':'+'} Team
    {open&&<ul role="group"><li {...props(1,'Members')}>Members</li><li {...props(2,'Roles')}>Roles</li></ul>}</li>
 </ul><output>{['Team','Members','Roles'][active]}</output></>
}

function Calendar(){
 const [day,choose]=useState(2)
 const date='2026-02-'+String(day).padStart(2,'0')
 return <><h2>February 2026</h2><div className="month">
  {['Su','Mo','Tu','We','Th','Fr','Sa'].map(d=><span key={d}>{d}</span>)}
  {Array.from({length:28},(_,i)=><button key={i} aria-pressed={day===i+1} onClick={()=>choose(i+1)}>{i+1}</button>)}
 </div><output>{date} · {events.find(e=>e.date===date)?.detail||'No activity'}</output></>
}

function Rules(){
 const [rules,set]=useState([])
 const [mode,change]=useState('all')
 const rows=people.filter(person=>!rules.length||rules[mode==='all'?'every':'some'](rule=>Object.values(person).includes(rule)))
 return <><label>Match<select value={mode} onChange={e=>change(e.target.value)}><option>all</option><option>any</option></select></label>
 {rules.map((rule,i)=><div key={i}><label>Rule {i+1}<select value={rule} onChange={e=>set(rules.map((r,j)=>i===j?e.target.value:r))}>
 {['Viewer','Owner','Active','Invited'].map(v=><option key={v}>{v}</option>)}</select></label>
 <button onClick={()=>set(rules.filter((_,j)=>i!==j))}>Remove {i+1}</button></div>)}
 <button onClick={()=>set([...rules,'Viewer'])}>Add rule</button>
 <output>{rows.map(p=>p.name).join(', ')||'No matches'}</output></>
}

export default function Records({id}){
 const [order,set]=useState('')
 const [actor,filter]=useState('')
 if(id==='FX04-01')return <table><caption>Workspace members</caption>
  <thead><tr><th scope="col" aria-sort={order||'none'}><button onClick={()=>set(order==='ascending'?'descending':'ascending')}>Name</button></th><th scope="col">Role</th></tr></thead>
  <tbody>{orderMembers(people,order).map(p=><tr key={p.name}><td>{p.name}</td><td>{p.role}</td></tr>)}</tbody></table>
 if(id==='FX04-02')return <Rules/>
 if(id==='FX04-04')return <ol className="sequence">{events.map(event=><li key={event.date}><time>{event.date}</time>
    <details><summary>{event.action} · {event.actor}</summary>{event.detail}</details></li>)}</ol>
 if(id==='FX04-05')return <Calendar/>
 if(id==='FX04-06')return <Tree/>
 return <><label>Actor<select value={actor} onChange={e=>filter(e.target.value)}><option value="">Everyone</option><option>Mina</option><option>Ravi</option></select></label>
  <ol>{events.filter(e=>!actor||e.actor===actor).reverse().map(e=><li key={e.date}><time>{e.date}</time> · {e.actor} · {e.detail}</li>)}</ol></>
}
