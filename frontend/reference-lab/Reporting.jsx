import React,{useState} from 'react'
import UsageTrend from '../src/features/dashboard/components/UsageTrend.jsx'

const daily=[41,62,36,42,59,35,37,58,54,36,76,55,41,70].map((requests,i)=>({
 date:'2026-02-'+String(i+1).padStart(2,'0'),requests
}))
const sum=items=>items.reduce((n,item)=>n+item.requests,0)
function Metric({rows}){
 return <article className="card"><h3>Requests</h3><strong>{sum(rows)}</strong><p>Peak · {Math.max(...rows.map(d=>d.requests))}</p></article>
}

function Compare(){
 const [series,set]=useState('Requests')
 return <><label>Compare<select value={series} onChange={e=>set(e.target.value)}><option>Requests</option><option>Peak</option></select></label>
  {['Prior week','Current week'].map((label,i)=>{
   const rows=daily.slice(i*7,i*7+7)
   const value=series==='Requests'?sum(rows):Math.max(...rows.map(r=>r.requests))
   return <label key={label}>{label} · {value}<meter value={value} max={series==='Requests'?500:100}/></label>
  })}</>
}

function Saved(){
 const [views,save]=useState([])
 const [days,set]=useState(7)
 return <><label>Reporting window<select value={days} onChange={e=>set(Number(e.target.value))}>
  {[3,7,14].map(d=><option key={d} value={d}>{d} days</option>)}</select></label>
  <button disabled={views.includes(days)} onClick={()=>save([...views,days])}>Save local view</button>
  {views.map(n=><div key={n}><button onClick={()=>set(n)}>Restore {n} days</button>
   <button onClick={()=>save(views.filter(v=>v!==n))}>Forget {n} days</button></div>)}
  <Metric rows={daily.slice(-days)}/><small>Views last until this example closes.</small></>
}

function Grid(){
 const [sections,set]=useState(['Volume','Seats','Billing'])
 return <><div className="report-cards">{sections.map((name,i)=><section className="card" key={name}>
   <h3>{name}</h3><p>{{Volume:sum(daily)+' requests',Seats:'5 of 8 used',Billing:'Due 1 March'}[name]}</p>
   <button disabled={!i} onClick={()=>set([name,...sections.filter(n=>n!==name)])}>Pin {name} first</button>
  </section>)}</div><output>{sections[0]} first</output></>
}

export default function Reporting({id}){
 const [prior,set]=useState(false)
 const [date,change]=useState('2026-02-01')
 if(id==='FX06-01')return <><button aria-pressed={prior} onClick={()=>set(!prior)}>Prior week</button>
  <Metric rows={prior?daily.slice(0,7):daily.slice(7)}/></>
 if(id==='FX06-02')return <details className="card studio-chart"><summary>Usage history</summary>
  <UsageTrend usage={{daily,usedRequests:sum(daily),includedRequests:1000}}/></details>
 if(id==='FX06-03')return <Compare/>
 if(id==='FX06-04'){
  const rows=daily.filter(row=>row.date>=date)
  return <><label>Recorded since<input type="date" value={date} onChange={e=>change(e.target.value)}/></label>
   <output>{rows.length} dates · {sum(rows)} requests</output>
   <button onClick={()=>change(daily[0].date)}>Reset dates</button></>
 }
 if(id==='FX06-05')return <Saved/>
 return <Grid/>
}
