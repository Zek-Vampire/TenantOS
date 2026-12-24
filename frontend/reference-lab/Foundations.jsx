import Textures from './Textures.jsx'
import MediaTools from './MediaTools.jsx'
import Writing from './Writing.jsx'
import Overlays from './Overlays.jsx'
import Reporting from './Reporting.jsx'
import Collaboration from './Collaboration.jsx'
import Records from './Records.jsx'
import Delivery from './Delivery.jsx'
import AccessForms from './AccessForms.jsx'
import WorkspaceNav from './WorkspaceNav.jsx'
import MotionRecipes from './MotionRecipes.jsx'
import HookExamples from './HookExamples.jsx'
import Analytics from './Analytics.jsx'
import DataViews from './DataViews.jsx'
import Feedback from './Feedback.jsx'
import React,{useState,useLayoutEffect,useRef} from 'react'
import {createPortal} from 'react-dom'
import {Button,Badge} from '../src/components/Primitives.jsx'
import variables from '../src/styles/variables.css?inline'
import css from '../src/styles/global.css?inline'
import local from './specimen.css?inline'

const panels = {
  FX10: Textures,
  FX09: MediaTools,
  FX08: Writing,
  FX07: Overlays,
  FX06: Reporting,
  FX05: Collaboration,
  FX01: WorkspaceNav,
  FX02: AccessForms,
  FX03: Delivery,
  FX04: Records,
  F16: MotionRecipes,
  F15: HookExamples,
  F10: Analytics,
  F6: DataViews,
  F5: Feedback
}

function Preview({item,paused,reduce}){
 const Panel=item.id==='FX05-01'?Example:panels[item.id.split(/[.-]/)[0]] || Example
 const host=useRef(null)
 const [root,setRoot]=useState(null)
 const [invert,set]=useState(false)
 const [night,sync]=useState(false)
 useLayoutEffect(()=>{
   const el=host.current
   setRoot(el.shadowRoot||el.attachShadow({mode:'open'}))
   const studio=el.closest('.studio')
   const refresh=()=>sync(studio.classList.contains('night'))
   refresh()
   const observer=new MutationObserver(refresh)
   observer.observe(studio,{attributes:true,attributeFilter:['class']})
   return ()=>observer.disconnect()
 },[])
 return <div ref={host} data-theme={night!==invert?'dark':'light'}>
   {root&&createPortal(<>
     <style>{variables.replace(/:root(\[data-theme=[^\]]+\])/g,':host($1)').replaceAll(':root',':host')+css+local+
       (reduce||paused?'*{animation:none!important;transition:none!important}':'')}</style>
     <div className="spec">
       <div><Button variant="secondary" onClick={()=>set(!invert)}>Switch palette</Button></div>
       <Panel id={item.id} paused={paused} still={reduce||paused}/>
     </div>
   </>,root)}
 </div>
}

function AvatarGroup({stack}){
 const [all,show]=useState(false)
 const people=['Asha Rao','Ben Ward','Chidi Okafor','Dana Lee']
 const src="data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><rect width="36" height="36" fill="#274662"/><circle cx="18" cy="13" r="7" fill="#ace5dc"/><path d="M5 36Q5 21 18 21T31 36" fill="#ace5dc"/></svg>')
 return <>
   <div className="row" aria-hidden={stack||undefined} style={{gap:stack?0:8}}>
     {people.slice(0,all?4:2).map((name,i)=> <span className="user-avatar" style={{marginInlineStart:stack&&i?-9:0,overflow:'hidden'}} key={name}>
       {i===0?<img alt={stack?'':name} width="36" src={src}/>:<span role="img" aria-label={name}>{name.split(' ').map(s=>s[0]).join('')}</span>}
     </span>)}
   </div>
   {stack&&<p>{people.slice(0,all?4:2).join(', ')}</p>}
   <Button aria-expanded={all} onClick={()=>show(!all)}>{all?'Show fewer':'Show 2 more'}</Button>
 </>
}

function Example({id}){

 const [active,set]=useState(false)
 const [message,say]=useState('')
 const [tone,choose]=useState('neutral')
 const labels={neutral:'Draft',success:'Active',warning:'Invited',danger:'Suspended',info:'Review'}
 if(id==='F9.3'||id==='FX05-01')return <AvatarGroup stack={id==='FX05-01'}/>
 if(id==='F1.1')return <>
   <div className="row">{['surface','text','muted','border','success','danger'].map(key=>
     <span key={key} data-swatch={key}><i style={{background:'var(--color-'+key+')'}}/>{key}</span>)}</div>
   <section className="card"><h2>Workspace settings</h2><p className="text-caption">Visible to administrators</p></section>
 </>
 if(id==='F1.2')return <>
   <label><input type="checkbox" checked={active} onChange={e=>set(e.target.checked)}/> Longer labels</label>
   <section className="card">
     <p className="text-display">12,806</p>
     <h2 className="text-heading-1">{active?'Requests by workspace and billing period':'Requests'}</h2>
     <h3 className="text-heading-2">Current period</h3>
     <p className="text-body">Usage resets monthly.</p>
     <small className="text-caption">Updated today</small>
   </section>
 </>
 if(id==='F1.3')return <>
   <section className={'card'+(active?' raised':'')}><h2>Review roles</h2>
    <p>Check permissions before adding members.</p></section>
   <Button aria-pressed={active} onClick={()=>set(!active)}>{active?'Lower panel':'Raise panel'}</Button>
 </>
 if(id==='F2.1')return <>
   <label><input type="checkbox" checked={active} onChange={e=>set(e.target.checked)}/> Disable actions</label>
   <div className="row">{['primary','secondary','danger','ghost'].map(v=>
     <Button key={v} variant={v} disabled={active} onClick={()=>say(v+' activated')}>{v}</Button>)}</div>
   <output>{message}</output>
 </>
 return <>
   <label>Membership<select value={tone} onChange={e=>choose(e.target.value)}>
     {Object.entries(labels).map(([key,label])=><option key={key} value={key}>{label}</option>)}
   </select></label>
   <div className="row"><Badge tone={tone} dot>{labels[tone]}</Badge></div>
 </>
}

export default Preview
