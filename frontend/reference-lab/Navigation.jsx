import React,{useState,useRef} from 'react'
import {Tabs} from './Controls.jsx'
import specs from './navigation.json'
import './navigation.css'

export const navigation=Object.fromEntries(specs.map(item=>[item.id,Navigation]))
export function kind(n){
 if([1,2,3,7,8,19,26].includes(n))return 'tabs'
 if([4,14,15,17,22,24].includes(n))return 'panel'
 if([5,6,11,12,13,16,18,21,27].includes(n))return 'expand'
 return 'dock'
}
function Navigation({item,paused,reduce}){
 const n=Number(item.id.slice(-3))
 const [open,toggle]=useState(false)
 const [result,choose]=useState('')
 const [playing,play]=useState(false)
 const trigger=useRef()
 const panel=useRef()
 const type=kind(n)
 function close(){
  toggle(false)
  play(false)
  trigger.current.focus()
 }
 function select(name){
  choose(name)
  if(type==='expand')close()
 }
 const options=['Read','Tag','Save'].map((label,i)=>
   <button key={label} aria-pressed={result===label} onClick={()=>select(label)}>{label}</button>)
 return <section className={'navigation nav'+n+(reduce?' reduce':'')+(paused?' paused':'')}
   onKeyDown={e=>{if(e.key==='Escape'&&open)close()}}
   onBlur={e=>{if(open&&!e.currentTarget.contains(e.relatedTarget))toggle(false)}}>
   {type==='tabs'?<Tabs/>:type==='panel'?<>
     <button ref={trigger} onClick={()=>panel.current.showModal()}>{item.title}</button>
     <dialog ref={panel} onClose={()=>play(false)} aria-labelledby="label" role={n===22?'alertdialog':'dialog'}>
       <h2 id="label">{n===22?'Remove sample?':item.title}</h2>
       {n===24?<><div className={'film '+(playing?'play':'')} aria-label="Simulated landscape video"/>
         <button onClick={()=>play(!playing)}>{playing?'Pause clip':'Play clip'}</button></>:<p>Local edition · Coastal field notes</p>}
       <form method="dialog">
         <button>Close</button>
         {n===22&&<button onClick={()=>choose('Removed')}>Remove</button>}
       </form>
     </dialog>
   </>:type==='expand'?<>
     <button ref={trigger} aria-expanded={open} aria-controls="choices" onClick={()=>toggle(!open)}>
       {open?'Close':item.title}
     </button>
     {open&&<div id="choices">{n===12?<form onSubmit={e=>{e.preventDefault();select(e.target.elements.tag.value)}}>
       <label>New tag<input required name="tag"/></label><button type="submit">Add</button>
     </form>:n===21||n===11||n===13||n===16?<p>Edition 01 · Tide pools and coastal trails</p>:options}</div>}
   </>:<div className="links">{options}</div>}
   <output>{result}</output>
 </section>
}
