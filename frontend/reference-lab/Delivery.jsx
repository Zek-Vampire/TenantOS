import React,{useState} from 'react'
import {ToastProvider,useToast} from '../src/components/ToastProvider.jsx'
import {Alert} from '../src/components/FieldFeedback.jsx'
import NetworkNotice from '../src/components/NetworkNotice.jsx'
import {Button} from '../src/components/Primitives.jsx'

function Emitter({failed}){
 const {notify}=useToast()
 return <Button onClick={()=>notify(failed?'Delivery failed':'Invite queued',{tone:failed?'error':'success'})}>{failed?'Fail delivery':'Queue invite'}</Button>
}

function Skeletons(){
 const [type,set]=useState('Summary')
 return <><label>Loading preview<select value={type} onChange={e=>set(e.target.value)}>
  <option>Summary</option><option>Members</option><option>Chart</option></select></label>
  <p role="status">Loading {type.toLowerCase()}</p>
  <div aria-hidden="true" className="skeleton-set">{type==='Summary'?<><i style={{width:'40%'}}/><i style={{height:42}}/></>:
    type==='Members'?[1,2,3].map(n=><div key={n}><i style={{borderRadius:'50%',width:36,height:36}}/><i style={{flex:1}}/></div>):
    <div style={{alignItems:'end'}}>{[34,88,42,70,102].map(height=><i key={height} style={{flex:1,height}}/>)}</div>}</div></>
}

export default function Delivery({id,paused}){
 const [value,set]=useState(0)
 switch(id){
  case 'FX03-01':return <ToastProvider paused={paused}><div className="row"><Emitter/><Emitter failed/></div></ToastProvider>
  case 'FX03-02':return <><label>Seat count<input type="number" min="1" value={value} onChange={e=>set(e.target.value)} aria-invalid={value<1} aria-describedby="seat-note"/></label>
   <div id="seat-note">{value<1?<Alert tone="error">Add at least one seat.</Alert>:<Alert>{value} seats requested</Alert>}</div></>
  case 'FX03-03':return value?<Button onClick={()=>set(0)}>Show maintenance</Button>:<aside aria-label="Maintenance">
    <Alert tone="warning" title="Scheduled maintenance">Reports pause at 18:00 UTC for ten minutes.</Alert>
    <Button onClick={()=>set(1)}>Dismiss banner</Button></aside>
  case 'FX03-04':return <><label>Export progress<progress max="4" value={value}/></label><output>{value*25}% complete</output>
    <Button onClick={()=>set((value+1)%5)}>{value===4?'Reset export':'Process batch'}</Button></>
  case 'FX03-05':return <Skeletons/>
  case 'FX03-06':return <section className="card"><h2>Invoice history</h2>
    {value===2?<Alert>Invoices restored</Alert>:<>
      <Alert tone="error">{value?'Retry failed. Try again.':'Request timed out.'}</Alert>
      <p>Last available balance · $420</p><Button onClick={()=>set(value+1)}>Retry</Button></>}</section>
  case 'FX03-07':return <><p>Turn browser networking off to preview the workspace warning.</p><NetworkNotice demo={Boolean(value)}/>
    <Button onClick={()=>set(1-value)}>{value?'Preview live':'Preview demo'}</Button></>
 }
}
