import React,{useState,useRef} from 'react'

function Editor(){
 const field=useRef()
 const [blocks,set]=useState([])
 function style(tag){
  const el=field.current
  const text=el.value
  const start=el.selectionStart,end=el.selectionEnd
  if(start===end)return
  set([...blocks,{tag,text:text.slice(start,end)}])
  el.setRangeText('',start,end,'end')
  el.focus()
 }
 return <><label>Compose · select text to append to the document<textarea defaultValue="Access review" ref={field}/></label>
  <div><button onClick={()=>style('strong')}>Bold</button><button onClick={()=>style('em')}>Italic</button>
  <button disabled={!blocks.length} onClick={()=>set(blocks.slice(0,-1))}>Undo</button></div>
  <article aria-label="Draft">{blocks.map(({tag:Tag,text},i)=><Tag key={i}>{text} </Tag>)}</article></>
}

function Markdown(){
 const [text,set]=useState('# Release notes')
 return <><label>Markdown · headings, paragraphs and bullet lists<textarea value={text} onChange={e=>set(e.target.value)}/></label>
  <article aria-label="Preview">{text.split('\n').map((line,i)=>{
   if(line.startsWith('# '))return <h2 key={i}>{line.slice(2)}</h2>
   if(line.startsWith('- '))return <ul key={i}><li>{line.slice(2)}</li></ul>
   return <p key={i}>{line}</p>
  })}</article></>
}

function Copy(){
 const [message,set]=useState('')
 async function copy(){
  try{await navigator.clipboard.writeText('workspace-demo-42');set('Copied')}
  catch{set('Select the code above to copy manually.')}
 }
 return <><code>workspace-demo-42</code><button onClick={copy}>Copy sample ID</button><output>{message}</output></>
}

function Snippet(){
 const [wrap,toggle]=useState(false)
 return <><button aria-pressed={wrap} onClick={()=>toggle(!wrap)}>Wrap lines</button>
  <pre tabIndex={0} style={{whiteSpace:wrap?'pre-wrap':'pre',overflow:'auto'}}><code><b>const</b>{' labels = ["Members", "Roles", "Billing", "Settings"];\n'}<b>export default</b> labels;</code></pre></>
}

function Document(){
 const [page,go]=useState(0)
 const [zoom,set]=useState(false)
 return <><button aria-pressed={zoom} onClick={()=>set(!zoom)}>Enlarge text</button>
  <article className="card" style={{fontSize:zoom?'1.4rem':'1rem'}}>
   <h3>{page?'Findings':'Workspace review'}</h3>
   {page?'Two invitations need confirmation.':'February · Prepared for sample workspace owners.'}
  </article>
  <output>Page {page+1} of 2</output>
  <button onClick={()=>go(1-page)}>{page?'Previous page':'Next page'}</button></>
}

export default function Writing({id}){
 const View=[null,Editor,Snippet,Copy,Markdown,Document][Number(id.slice(-1))]
 return <div className="writing"><View/></div>
}
