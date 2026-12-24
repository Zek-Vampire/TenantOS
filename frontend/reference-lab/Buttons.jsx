import React,{useRef,useState,useEffect} from 'react'
import specs from './buttons.json'
import './buttons.css'

export const buttons=Object.fromEntries(specs.map((_,i)=>['R01-'+String(i+1).padStart(3,'0'),Button]))
function Button({item}){
  const n=Number(item.id.split('-')[1])
  const {effect,trigger,icon,label,duration}=specs[n-1]
  const [state,set]=useState('')
  const [count,run]=useState(0)
  const start=useRef(null)
  const timer=useRef()
  useEffect(()=>()=>clearTimeout(timer.current),[])
  const toggle=n===4||n===12
  function track(e){
    const b=e.currentTarget
    const rect=b.getBoundingClientRect()
    const x=e.clientX-rect.left,y=e.clientY-rect.top
    b.style.setProperty('--x',x+'px')
    b.style.setProperty('--y',y+'px')
    b.style.setProperty('--dx',(x-rect.width/2)*.22+'px')
    b.style.setProperty('--dy',(y-rect.height/2)*.28+'px')
    if(n===11&&start.current!==null)b.style.setProperty('--slide',Math.max(0,Math.min(88,e.clientX-start.current))+'px')
  }
  async function activate(){
    if(n===10&&state==='Saving…')return
    run(v=>v+1)
    if(toggle)return set(v=>v?'':n===4?'Following':'On')
    if(n===22){
      try{await navigator.clipboard.writeText('Studio sample');set('Copied')}
      catch{set('Copy unavailable. Select Studio sample manually.')}
    }else if(n===10){
      set('Saving…')
      timer.current=setTimeout(()=>set('Saved'),duration)
    }else set(label+' activated')
  }
  return <>
    <small>{trigger} · {effect} · {duration} ms</small>
    <div className="pad">
      <button className={'sample b'+n} style={{'--time':duration+'ms'}}
        aria-pressed={toggle?Boolean(state):undefined}
        aria-label={label}
        onPointerDown={e=>{
          track(e)
          if(n===11){start.current=e.clientX;e.currentTarget.setPointerCapture(e.pointerId)}
        }}
        onPointerMove={track}
        onPointerCancel={e=>{start.current=null;e.currentTarget.style.removeProperty('--slide')}}
        onPointerUp={e=>{
          if(n===11&&start.current!==null&&e.clientX-start.current>54)activate()
          start.current=null
          e.currentTarget.style.removeProperty('--slide')
        }}
        onClick={e=>{if(n!==11||!e.detail)activate()}}>
        <i key={count}>{state&&n===4?'✓':icon}</i>
        <span>{toggle&&state?state:label}</span>
        {count>0&&[7,29,32].includes(n)&&<em key={'wave'+count}/>}
      </button>
    </div>
    <output>{state|| (n===22?'Studio sample':'Ready')}</output>
  </>
}
