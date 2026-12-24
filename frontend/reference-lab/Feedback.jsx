import React,{useState} from 'react'
import {TextField,Alert} from '../src/components/FieldFeedback.jsx'
import {Button} from '../src/components/Primitives.jsx'
import {ToastProvider,useToast} from '../src/components/ToastProvider.jsx'
import StateFeedback from '../src/components/StateFeedback.jsx'

function Notify(){
 const toast=useToast()
 return <Button onClick={()=>toast.notify('Review saved')}>Save review</Button>
}

export default function Feedback({id,paused}){
 const [value,type]=useState('')
 const [status,change]=useState('')
 const [tone,set]=useState('info')
 if(id==='F5.1')return <form onSubmit={event=>{
   event.preventDefault()
   change(value.trim()?'accepted':'invalid')
 }}>
   <TextField label="Workspace name" hint="Shown on sign-in" value={value}
     onChange={e=>{type(e.target.value);change('')}} error={status==='invalid'?'Enter a name':null}/>
   <Button type="submit">Check name</Button>
   {status==='accepted'&&<output>Name accepted</output>}
 </form>
 if(id==='F5.2')return <>
   <form role="search" onSubmit={event=>{event.preventDefault();change(value.trim())}}>
     <TextField label="Search members" type="search" value={value} onChange={e=>type(e.target.value)}/>
     <div className="row">
       <Button type="submit">Search</Button>
       {value&&<Button variant="secondary" onClick={e=>{
         e.currentTarget.form.querySelector('input').focus()
         type('');change('')
       }}>Clear</Button>}
     </div>
   </form>
   <output>{['Asha','Martin','Ali'].filter(name=>name.toLowerCase().includes(status.toLowerCase())).join(', ')||'No results'}</output>
 </>
 if(id==='F5.3'){
   const messages={info:'Changes apply to this workspace.',warning:'You have unsaved changes.',error:'Save failed. Retry when connected.',success:'Branding saved.'}
   return <>
     <label>Tone<select value={tone} onChange={e=>set(e.target.value)}>
       {Object.keys(messages).map(key=><option key={key}>{key}</option>)}
     </select></label>
     <Alert tone={tone} title="Settings">{messages[tone]}</Alert>
   </>
 }
 if(id==='F5.4')return <ToastProvider paused={paused}><Notify/></ToastProvider>
 if(id==='F5.5')return <section className="card loading-demo">
   <StateFeedback status={status||'loading'} skeleton loadingLabel="Loading report"
     onRetry={()=>change('loading')} error={{message:'No connection'}}>
     <h2>Requests this week</h2><p>2,800 across 3 routes</p>
   </StateFeedback>
   <div className="row">
     <Button variant="secondary" onClick={()=>change('error')}>Simulate error</Button>
     <Button onClick={()=>change('ready')}>Finish loading</Button>
   </div>
 </section>
 return <StateFeedback status="ready" isEmpty={!status} emptyTitle="No roles yet"
   emptyDescription="Start with read access." emptyAction={<Button onClick={()=>change('ready')}>Add reviewer</Button>}>
   <p>Reviewer · Read only</p>
 </StateFeedback>
}
