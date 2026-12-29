import React,{useState,useEffect,useRef} from 'react'

function Grain({active}){
 const surface=useRef()
 useEffect(()=>{
  const ctx=surface.current.getContext('2d')
  const data=ctx.createImageData(240,128)
  let seed=211
  for(let i=0;i<data.data.length;i+=4){
   seed=(seed*16807)%2147483647
   data.data.set([255,255,255,active?seed%96:0],i)
  }
  ctx.putImageData(data,0,0)
 },[active])
 return <canvas width="240" height="128" ref={surface} aria-hidden="true"/>
}

function Scroll({still,reveal}){
 const [distance,set]=useState(0)
 const visible=still||distance>=72
 return <div className="effect-scroll" tabIndex={0} role="region" aria-label="Scroll sample" onScroll={e=>set(e.currentTarget.scrollTop)}>
   <p>Scroll to inspect the next report.</p>
   {!reveal&&<div className="far-layer" style={{transform:'translateY('+(still?0:distance*.45)+'px)'}}/>}
   <section className="report-reveal" style={{opacity:reveal&&!visible?0:1,transition:still?'none':'opacity 200ms ease-out'}}>
    <h3>Monthly totals</h3><p>702 requests</p>
   </section>
 </div>
}

export default function Textures({id,still}){
 const [active,set]=useState(true)
 const n=Number(id.slice(-1))
 if(n===5||n===6)return <Scroll still={still} reveal={n===6}/>
 if(n===7)return <><button onClick={()=>set(!active)}>{active?'Open billing':'Back to overview'}</button>
   <section key={String(active)} className={'card '+(still?'':'turn-page')}><h2 aria-live="polite">{active?'Overview':'Billing'}</h2>
    <p>{active?'8 seats':'Invoice due in March'}</p></section></>
 return <><button aria-pressed={active} onClick={()=>set(!active)}>Apply effect</button>
  <div className={'sample-surface surface-'+n+(active?' enabled':'')}>
   {n===3&&<Grain active={active}/>}<strong>Workspace preview</strong>
  </div></>
}
