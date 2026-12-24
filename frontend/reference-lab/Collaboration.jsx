import React,{useState,useRef} from 'react'
const people=['Asha','Ben','Cora']

function Picker(){
 const [query,set]=useState('')
 const [members,select]=useState([])
 const results=people.filter(p=>!members.includes(p)&&p.toLowerCase().includes(query.toLowerCase()))
 return <><label>Find members<input type="search" value={query} onChange={e=>set(e.target.value)}/></label>
  {results.map(name=><button key={name} onClick={()=>{select([...members,name]);set('')}}>Add {name}</button>)}
  {!results.length&&<p>No candidates</p>}
  <output>{members.length} selected</output>
  {members.map(name=><button key={name} onClick={()=>select(members.filter(p=>p!==name))}>Remove {name}</button>)}</>
}

function Thread(){
 const [comments,post]=useState([])
 const [text,set]=useState('')
 return <><ol aria-label="Conversation" aria-live="polite">{comments.map((entry,i)=><li key={i}>You · {entry}</li>)}</ol>
  <form onSubmit={e=>{e.preventDefault();if(text.trim()){post([...comments,text.trim()]);set('')}}}>
    <label>Local comment<textarea value={text} maxLength={300} onChange={e=>set(e.target.value)}/></label>
    <button disabled={!text.trim()}>Post comment</button>
  </form></>
}

function Mention(){
 const [text,set]=useState('')
 const ref=useRef()
 const term=text.match(/(?:^|\s)@(\w*)$/)?.[1]
 function add(name){
  set(text.slice(0,text.lastIndexOf('@'))+'@'+name+' ')
  ref.current.focus()
 }
 return <><label>Note · type @ to mention<input value={text} ref={ref} onChange={e=>set(e.target.value)}/></label>
  {term!==undefined&&people.filter(p=>p.toLowerCase().startsWith(term.toLowerCase())).map(p=>
   <button key={p} onClick={()=>add(p)}>Mention {p}</button>)}
  <p>{text.split(/(@\w+)/).map((s,i)=>people.includes(s.slice(1))&&s.startsWith('@')?<mark key={i}>{s}</mark>:s)}</p></>
}

function Inbox(){
 const notices=['Invite accepted','Report ready']
 const [read,set]=useState([])
 const [unread,toggle]=useState(false)
 return <><output>{notices.length-read.length} unread</output>
  <label><input type="checkbox" checked={unread} onChange={()=>toggle(!unread)}/>Unread only</label>
  {notices.filter(n=>!unread||!read.includes(n)).map(n=><p key={n}>{n} {read.includes(n)?'Read':
   <button onClick={()=>set([...read,n])}>Mark {n} read</button>}</p>)}
  {unread&&read.length===notices.length&&<p>All caught up</p>}</>
}

function Presence(){
 const [status,set]=useState('Available')
 return <><label>My availability<select value={status} onChange={e=>set(e.target.value)}>
  <option>Available</option><option>Away</option><option>Offline</option></select></label>
  <output><span aria-hidden="true">{{Available:'●',Away:'◐',Offline:'○'}[status]}</span> Asha · {status}</output>
  <p>Local preview only</p></>
}

export default function Collaboration({id}){
 const View=[null,null,Picker,Thread,Mention,Inbox,Presence][Number(id.slice(-1))]
 return <div className="collaborate"><View/></div>
}
