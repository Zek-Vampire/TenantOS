import React, {useState} from 'react'
import {useDebouncedValue} from '../src/hooks/useDebouncedValue'
import {useMediaQuery} from '../src/hooks/useMediaQuery'

function Search(){
  const [text,set]=useState('')
  const query=useDebouncedValue(text,text?300:0)
  return <><label>Filter roles<input type="search" value={text} onChange={e=>set(e.target.value)}/></label>
    <output>{['Owner','Member','Viewer'].filter(role=>role.toLowerCase().includes(query.toLowerCase())).join(', ')||'No roles'}</output></>
}

function Menu(){
  const wide=useMediaQuery('(min-width: 961px)')
  const [open,set]=useState(false)
  return <>{!wide&&<button aria-expanded={open} onClick={()=>set(!open)}>Actions</button>}
    {(wide||open)&&<ul><li>Review permissions</li><li>View members</li></ul>}
    <output>{wide?'Inline actions':'Compact menu'}</output></>
}

export default function HookExamples({id}){
  return id==='F15.1'?<Search/>:<Menu/>
}
