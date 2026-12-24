import React,{useState} from 'react'
import {Viewport} from './Viewport.jsx'
import specs from './devices.json'
import './devices.css'

function build({scene,T}){
 const object=new T.Mesh(new T.TorusKnotGeometry(1,.33,110,12),new T.MeshStandardMaterial({color:0x36c7ad,roughness:.3}))
 scene.add(object)
 return {update:t=>object.rotation.set(.4,t*4,.1)}
}

export default function Devices({item,paused,reduce}){
 const n=Number(item.id.slice(-3))
 const [mode,set]=useState(0)
 const [key,press]=useState('')
 const [angle,turn]=useState(0)
 const label=specs[n-1].effect
 const panels=['Usage','Members','Reports']
 return <div className={'hardware d'+n+(paused||reduce?' static':'')}>
  <small>Unbranded local study · {label}</small>
  {n===10?<><Viewport build={build} label={label} n={n} t={angle/100}/>
    <label>Orbit scene<input type="range" value={angle} onChange={e=>turn(+e.target.value)}/></label></>:
   n===3?<div className="keys">{['Dim','Play','Mute','Q','W','E','A','S','D','Shift','Space','Enter'].map(k=>
    <button key={k} aria-pressed={key===k} onClick={()=>press(k)}>{k}</button>)}</div>:<>
    <div className="device-frame" aria-hidden="true">
     <div className="screen">
      {n===1&&<div className="tabs-shell">● ● ●　{panels[mode]}</div>}
      {n===8&&<div className="address">‹　›　 workspace.test</div>}
      {[2,7,9].includes(n)&&<i className="camera-cut"/>}
      {n===4?<strong style={{transform:'rotate('+angle+'deg)'}}>↑</strong>:<b>{panels[mode]}</b>}
      {n===5?<svg viewBox="0 0 180 64"><path fill="none" stroke="currentColor" strokeWidth="4" d={'M0 48L45 20L90 '+(52-mode*18)+'L180 10'}/></svg>:
       <p key={mode}>{['702 requests','8 people','3 reviews'][mode]}</p>}
      {n===6&&<div className="dock">{panels.map((p,i)=><b key={p} className={mode===i?'raised':''}>{p[0]}</b>)}</div>}
     </div>
    </div>
    {n===4&&<label>Compass crown<input type="range" max="360" value={angle} onChange={e=>turn(+e.target.value)}/></label>}
    <button onClick={()=>set((mode+1)%3)}>{n===4?'Change complication':'Next screen'}</button>
   </>}
   <output>{n===3?key:n===10?angle+'%':panels[mode]+(n===4?' · '+angle+'°':'')}</output>
 </div>
}
