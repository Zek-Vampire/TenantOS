import React,{useState} from 'react'
import variants from './surfaces.json'
import './surfaces.css'

const topics=['Field notes','Review queue','Atlas','Daylight','Research','Wayfinding','Sound check','Delivery']
const details=['Observations from the coast','Three proofs ready for sign-off','A local map of the dunes','Sunrise color studies','Interview notes collected','A trail through the marsh','Listening stations along the path','Final print files prepared']
function Landscape({n}){
 return <svg viewBox="0 0 240 100" aria-hidden="true">
  <rect width="240" height="100" fill="#b9e9e1"/>
  <circle cx={60+n*14} cy="42" r="24" fill="#ffc85b"/>
  <path d={`M0 70 Q${80+n*6} 0 120 52 T240 35 V100 H0Z`} fill="#409689"/>
  <path d={`M0 60 Q${80-n*4} 114 164 60 T240 57 V100 H0Z`} fill="#125458"/>
 </svg>
}
function Tiles({item}){
 const n=Number(item.id.slice(-3))
 const [active,set]=useState(-1)
 const total=[0,8,4,3,4,2,6,5,4,6,4,6][n]
 return <>
  <section className={'tiles layout'+n}>
    {topics.slice(0,total).map((name,i)=><button key={i} style={{'--order':i}} aria-pressed={active===i}
      onClick={()=>set(i===active?-1:i)}>
      {([4,9,11].includes(n)||(n===10&&active===i)||(n===7&&!i))&&<Landscape n={i}/>}
      {n===5?<code>{i?'render(atlas)':'const atlas = collect()'}</code>:n===6?<small>@studio_{i+1} · sample</small>:<small>0{i+1}</small>}
      <strong>{name}</strong>
      {(active===i||n===6||n===9&&i%2===1)&&<span>{details[i]}</span>}
    </button>)}
  </section>
  <output>{active<0?'Explore the coastal edition':topics[active]+' · '+details[active]}</output>
 </>
}
function Surface({item,paused,reduce}){
 const n=Number(item.id.slice(-3))
 const [active,set]=useState(false)
 const [note,post]=useState('')
 const count=[2,3,27,31].includes(n)?3:1
 function position(e){
   if(paused||reduce)return
   const box=e.currentTarget.getBoundingClientRect()
   const x=e.clientX-box.left,y=e.clientY-box.top
   const style=e.currentTarget.style
   style.setProperty('--px',x+'px')
   style.setProperty('--py',y+'px')
   style.setProperty('--tilt',((x/box.width-.5)*32)+'deg')
   style.setProperty('--pitch',((y/box.height-.5)*-24)+'deg')
 }
 return <>
  {n===31&&<small>Scroll through the stack or activate a cover</small>}
  <section className={'deck surface'+n+(active?' selected':'')} onPointerMove={position}
    onScroll={e=>{if(n===31&&!paused&&!reduce)e.currentTarget.style.setProperty('--depth',Math.min(1,e.currentTarget.scrollTop/120))}}>
    {Array.from({length:count},(_,i)=><button key={i} className="cover" style={{'--i':i}}
      aria-pressed={active} onClick={()=>set(!active)}>
      <small>{n===4?'Case study':n===5?'Team review':'Coastal Press'} / 0{i+1}</small>
      {[2,3,4,6,13,14,21,24,30,31].includes(n)&&<Landscape n={i+1}/>}
      <strong>{n===8?(active?'ON AIR':'STANDBY'):active&&[6,9].includes(n)?details[i]:topics[i]}</strong>
      {n===5&&<span>{active?'Ada + Ben + You':'Ada + Ben · Join review'}</span>}
      {n===1&&<span>{note||'Ada · Can we review the cover?'}</span>}
      {active&&[4,20].includes(n)&&<span>Eight field guides, a new index and an annotated trail map.</span>}
    </button>)}
  </section>
  {n===1&&active&&<form onSubmit={e=>{e.preventDefault();post(e.currentTarget.elements.comment.value)}}>
    <label>Comment<input name="comment" required/></label><button type="submit">Post locally</button></form>}
  <output>{active?'Selected · '+details[0]:'Select a cover'}</output>
 </>
}
export const surfaces=Object.fromEntries(variants.map(v=>[v.id,v.id.startsWith('R02')?Tiles:Surface]))
