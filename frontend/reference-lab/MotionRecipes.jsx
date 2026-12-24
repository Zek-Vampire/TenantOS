import React,{useState} from 'react'

export default function MotionRecipes({id,still}){
 const [active,set]=useState(false)
 if(id==='F16.1')return <button className={'card role-card'+(still?' static':'')} aria-pressed={active} onClick={()=>set(!active)}>
   <strong>Billing viewer</strong><br/>Read invoices and usage<br/>{active?'Selected':'Select role'}
 </button>
 if(id==='F16.2')return <>
   <button aria-expanded={active} onClick={()=>set(!active)}>Review access</button>
   {active&&<section className={'card'+(still?'':' reveal-role')}><h2>Billing viewer</h2>Cannot modify payment details.</section>}
 </>
 return <>
   <button aria-pressed={!active} onClick={()=>set(!active)}>Show texture</button>
   <section className={'workspace-cover '+(active?'':id==='F16.3'?'ambient':'technical')}>
     <strong>Atlas / Sandbox</strong><p>Preview workspace</p>
   </section>
 </>
}
