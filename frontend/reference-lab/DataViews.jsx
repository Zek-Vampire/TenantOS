import React,{useState} from 'react'
import {Button} from '../src/components/Primitives.jsx'
import FilterChips from '../src/components/FilterChips.jsx'
import {formatNumber} from '../src/utils/format'

const members=['Asha','Ben','Cora','Dee','Ella','Fiona','George'].map((name,i)=>({
 id:'user-'+i,name,role:i%2?'Viewer':'Manager',active:i<4
}))

function Card({title,description,action,children}){
 return <section className="card">
   <div className="row"><h2 className="text-heading-2">{title}</h2>{action}</div>
   <p className="text-caption">{description}</p>{children}
 </section>
}

function Table({columns,rows}){
 return <div className="scroll-data" role="region" aria-label="Member data" tabIndex={0}>
  <table>
   <thead><tr>{columns.map(c=><th scope="col" key={c.id}>{c.label}</th>)}</tr></thead>
   <tbody>{rows.map(row=><tr key={row.id}>{columns.map(c=>
     <td key={c.id}>{c.render?c.render(row):row[c.id]}</td>)}</tr>)}</tbody>
  </table>
 </div>
}

export default function DataViews({id}){
 const [open,toggle]=useState(false)
 const [page,setPage]=useState(1)
 const defaults=[{id:'active',label:'Active'},{id:'role',label:'Viewer'}]
 const [filters,set]=useState(defaults)
 if(id==='F6.1')return <Card title="Workspace seats" description="Current billing period"
    action={<Button aria-expanded={open} onClick={()=>toggle(!open)}>{open?'Hide details':'Details'}</Button>}>
    <p>7 of 12 seats assigned</p>{open&&<p>4 active · 3 pending invitations</p>}
 </Card>
 if(id==='F6.2')return <>
   <section className="stat"><p className="stat__label">API requests · {open?'May':'June'}</p>
    <strong className="stat__value">{formatNumber(open?10800:12000)}</strong>
    <p className="stat__hint" style={{color:open?'var(--color-danger)':'var(--color-success)'}}>
      {open?'Down 10% from April':'Up 11.1% from May'}
    </p>
   </section>
   <Button onClick={()=>toggle(!open)}>{open?'View June':'View May'}</Button>
 </>
 if(id==='F6.3')return <>
   <Button aria-pressed={open} onClick={()=>toggle(!open)}>Active only</Button>
   <Table columns={[{id:'name',label:'Member'},{id:'role',label:'Role'},
    {id:'active',label:'Status',render:m=>m.active?'Active':'Invited'}]}
    rows={members.filter(m=>!open||m.active)}/>
 </>
 if(id==='F6.4'){
   const total=Math.ceil(members.length/3)
   return <>
     <ul>{members.slice((page-1)*3,page*3).map(m=><li key={m.id}>{m.name}</li>)}</ul>
     <nav className="row" aria-label="Pagination">
       <Button variant="secondary" disabled={page<=1} onClick={()=>setPage(p=>Math.max(1,p-1))}>Previous</Button>
       <span role="status">Page {page} of {total}</span>
       <Button disabled={page>=total} onClick={()=>setPage(p=>Math.min(total,p+1))}>Next</Button>
     </nav>
   </>
 }
 const rows=members.filter(m=>filters.every(f=>f.id==='role'?m.role==='Viewer':m.active))
 return <>
   <FilterChips filters={filters} onRemove={id=>set(filters.filter(f=>f.id!==id))} onClear={()=>set([])}/>
   <output>{rows.length} members</output>
   <p>{rows.map(m=>m.name).join(', ')}</p>
   {!filters.length&&<Button onClick={()=>set(defaults)}>Apply filters</Button>}
 </>
}
