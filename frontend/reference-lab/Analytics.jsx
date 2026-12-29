import React,{useState} from 'react'
import UsageTrend from '../src/features/dashboard/components/UsageTrend.jsx'
import StateFeedback from '../src/components/StateFeedback.jsx'
import {Button} from '../src/components/Primitives.jsx'
import {formatNumber} from '../src/utils/format'

const daily=Array.from({length:90},(_,i)=>({
 date:new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10),
 requests:140+i*7+Math.round(90*Math.sin(i))
}))

function Range(){
 const [first,from]=useState(daily[83].date)
 const [last,to]=useState(daily[89].date)
 const invalid=!first||!last||first>last
 const selected=daily.filter(day=>day.date>=first&&day.date<=last)
 return <>
   <div className="row">{[7,30,90].map(n=><Button variant="secondary" key={n}
     onClick={()=>{from(daily[90-n].date);to(daily[89].date)}}>{n} days</Button>)}</div>
   <div className="row">
     <label>Start<input type="date" value={first} onChange={e=>from(e.target.value)}/></label>
     <label>End<input type="date" value={last} onChange={e=>to(e.target.value)}/></label>
   </div>
   <p>Local calendar dates, both endpoints included.</p>
   {invalid?<p role="alert">Choose a start date on or before the end date.</p>:
     <section className="card"><h2 className="text-heading-2">{first} – {last}</h2>
       <output>{selected.length} days recorded · {formatNumber(selected.reduce((a,d)=>a+d.requests,0))} requests</output>
     </section>}
 </>
}

export default function Analytics({id}){
 const [state,change]=useState('ready')
 const [expanded,show]=useState(false)
 if(id==='F10.2')return <Range/>
 const chart=<section className="card studio-chart">
   <StateFeedback status={state} error={{message:'Usage unavailable'}} onRetry={()=>change('ready')}
     loadingLabel="Loading usage" skeleton>
     <UsageTrend usage={{daily:state==='empty'?[]:daily.slice(-14),usedRequests:47900,includedRequests:80000}}/>
   </StateFeedback>
 </section>
 if(id==='F10.1')return <>
   <label>Panel state<select value={state} onChange={e=>change(e.target.value)}>
    {['ready','loading','empty','error'].map(s=><option key={s}>{s}</option>)}
   </select></label>{chart}
 </>
 return <div className="report-grid">
  <section className="card"><h2>Requests</h2><strong>47,900</strong></section>
  <section className="card"><h2>Seats</h2>6 of 8</section>
  {chart}
  <section className="card"><h2>Activity</h2><p>Reviewer invited</p>
    {expanded&&<p>New billing period started</p>}
    <Button aria-expanded={expanded} onClick={()=>show(!expanded)}>{expanded?'Less':'Show earlier'}</Button>
  </section>
 </div>
}
