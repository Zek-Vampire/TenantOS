import React, {useState,useEffect} from 'react'
import {createRoot} from 'react-dom/client'
import catalogue from './index.json'
import {examples} from './patterns.jsx'
import './studio.css'

function Studio(){
  const [id,select]=useState(location.hash.slice(1)||'FA1')
  const [query,search]=useState('')
  const [group,category]=useState('')
  const [key,reset]=useState(0)
  const [night,theme]=useState(false)
  const [paused,pause]=useState(false)
  const [reduce,motion]=useState(false)
  const [width,size]=useState('100%')
  useEffect(()=>{
    const change=()=>select(location.hash.slice(1)||'FA1')
    window.addEventListener('hashchange',change)
    return ()=>window.removeEventListener('hashchange',change)
  },[])
  const [system,sync]=useState(()=>matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(()=>{
    const m=matchMedia('(prefers-reduced-motion: reduce)')
    const changed=()=>sync(m.matches)
    m.addEventListener('change',changed)
    return ()=>m.removeEventListener('change',changed)
  },[])
  const item=catalogue.find(x=>x.id===id)
  const list=catalogue.filter(x=>(!group||group===x.group||group==='ready'&&examples[x.id]) &&
    (x.title+' '+x.id+' '+x.group).toLowerCase().includes(query.toLowerCase()))
  const Example=examples[id]
  return <div className={'studio'+(night?' night':'')+(paused?' paused':'')+(reduce?' reduce':'')}>
    <aside>
      <b>TenantOS / Studio</b>
      <input aria-label="Find a pattern" type="search" value={query} placeholder="Find by title or ID" onChange={e=>search(e.target.value)}/>
      <select aria-label="Category" value={group} onChange={e=>category(e.target.value)}>
        <option value="">All categories</option><option value="ready">Interactive only</option>
        {[...new Set(catalogue.map(x=>x.group))].map(g=><option key={g}>{g}</option>)}
      </select>
      <small>{list.length} matches · {Object.keys(examples).length} interactive</small>
      <nav aria-label="Examples" onKeyDown={e=>{
        if(!['ArrowDown','ArrowUp'].includes(e.key))return
        e.preventDefault()
        const next=e.key==='ArrowDown'?'nextElementSibling':'previousElementSibling'
        e.target[next]?.focus()
      }}>{list.map(x=><a key={x.id} href={'#'+x.id} aria-current={id===x.id?'page':undefined}>
        <small>{x.id} · {examples[x.id]?'Interactive':'Open'}</small>{x.title}</a>)}</nav>
    </aside>
    <main>
      <header>{item?.group} / {id}</header>
      <h1>{item?.title||'Unknown reference'}</h1>
      <div className="tools">
        <button onClick={()=>reset(key+1)}>Reset</button>
        <button aria-pressed={paused} onClick={()=>pause(!paused)}>{paused?'Resume':'Pause'}</button>
        <button aria-pressed={reduce} onClick={()=>motion(!reduce)}>Reduce motion</button>
        <button aria-pressed={night} onClick={()=>theme(!night)}>Dark</button>
        <select aria-label="Preview width" value={width} onChange={e=>size(e.target.value)}>
          <option value="100%">Fit</option>{[320,390,768,1440].map(n=><option key={n} value={n+'px'}>{n}px</option>)}
        </select>
      </div>
      <div className="stage"><article inert={paused ? '' : undefined} key={id+':'+key} style={{width}}>
        {Example?<Example item={item} paused={paused} reduce={reduce||system}/>:<p>Open requirement · no verified preview yet.</p>}
      </article></div>
      <footer>{item?.source} · {Example?'Original local simulation. No real account or external writes.':'Catalogue record only.'} {item?.description}</footer>
    </main>
  </div>
}
createRoot(document.getElementById('root')).render(<Studio/>)
