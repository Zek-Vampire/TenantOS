import React,{useState,useRef,useEffect} from 'react'

function Tip(){
 const [visible,set]=useState(false)
 return <div className="hint-wrap" onMouseEnter={()=>set(true)} onMouseLeave={()=>set(false)}>
  <button aria-describedby="hint" onFocus={()=>set(true)} onBlur={()=>set(false)}
    onClick={()=>set(true)} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();set(false)}}}>About pending seats</button>
  <span id="hint" role="tooltip" hidden={!visible}>Pending invites reserve seats until expiry.</span>
 </div>
}

function Context(){
 const [open,set]=useState(false)
 const [message,report]=useState('')
 const trigger=useRef()
 const menu=useRef()
 useEffect(()=>{if(open)menu.current.firstElementChild.focus()},[open])
 function close(){set(false);trigger.current.focus()}
 return <div onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))set(false)}}>
  <button ref={trigger} aria-haspopup="menu" aria-expanded={open} onClick={()=>set(!open)}
   onContextMenu={e=>{e.preventDefault();set(true)}}
   onKeyDown={e=>{if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){e.preventDefault();set(true)}}}>Report actions</button>
  {open&&<div role="menu" aria-label="Report actions" ref={menu} onKeyDown={e=>{
    if(e.key==='Escape'){e.stopPropagation();close()}
    if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){
     e.preventDefault()
     const items=Array.from(menu.current.children)
     const i=items.indexOf(e.target)
     const index={ArrowDown:(i+1)%items.length,ArrowUp:(i+items.length-1)%items.length,Home:0,End:items.length-1}
     items[index[e.key]].focus()
    }
   }}>
   {['Pin','Archive','Duplicate'].map(name=><button key={name} role="menuitem" tabIndex={-1}
    onClick={()=>{report(name+' selected');close()}}>{name}</button>)}
  </div>}
  <output>{message}</output>
 </div>
}

function Details(){
 const popup=useRef()
 const trigger=useRef()
 return <><button ref={trigger} aria-haspopup="dialog" onClick={()=>{popup.current.showPopover();popup.current.querySelector("button").focus()}}>Plan details</button>
  <div className="plan-float" ref={popup} popover="auto" role="dialog" aria-label="Plan details">
    <p>Standard · 8 seats · monthly</p>
    <button onClick={()=>{popup.current.hidePopover();trigger.current.focus()}}>Close details</button>
  </div></>
}

export default function Overlays({id}){
 return id==='FX07-03'?<Details/>:id==='FX07-04'?<Tip/>:<Context/>
}
