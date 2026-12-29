import React,{useEffect,useRef,useState} from 'react'

const art=['Dawn','Lagoon','Dusk'].map((name,i)=>{
 const sky=['#ffc991','#8adfd6','#454077'][i]
 const sea=['#813453','#13575e','#281438'][i]
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 260" width="480" height="260">
 <rect fill="${sky}" width="480" height="260"/><circle fill="#fff4c4" cx="${98+i*130}" cy="${112-i*20}" r="45"/>
 <path fill="${sea}" d="M0 144 Q120 ${80+i*50} 240 144 T480 144 V260 H0Z"/>
 <path stroke="#fff" opacity=".45" d="M28 210h106m100 12h75m-12-30h150"/></svg>`
 return {name,src:'data:image/svg+xml,'+encodeURIComponent(svg)}
})

function Gallery(){
 const [index,set]=useState(0)
 return <><figure><img src={art[index].src} alt={art[index].name+' over water'}/><figcaption aria-live="polite">{art[index].name}</figcaption></figure>
  <div className="row">{art.map(({src,name},i)=><button key={name} aria-pressed={i===index} onClick={()=>set(i)}>
   <img src={src} width="64" alt={name}/></button>)}</div></>
}

function Lightbox(){
 const dialog=useRef()
 return <><button onClick={()=>dialog.current.showModal()}>Enlarge lagoon</button>
  <dialog ref={dialog} aria-label="Lagoon preview">
   <img src={art[1].src} alt="Sun over a green lagoon"/>
   <button onClick={()=>dialog.current.close()}>Close preview</button>
  </dialog></>
}

function Playback({paused}){
 const media=useRef()
 const [error,set]=useState(false)
 useEffect(()=>{
  const player=media.current
  function stop(){if(document.hidden||paused)player.pause()}
  stop()
  document.addEventListener('visibilitychange',stop)
  return ()=>{document.removeEventListener('visibilitychange',stop);player.pause()}
 },[paused])
 return <><video ref={media} playsInline controls muted preload="metadata" onPlay={()=>{if(paused)media.current.pause()}}
  onError={()=>set(true)} aria-label="Silent tide animation" src="./tide.webm"/>
  <p>Silent animated waves. Use the player to pause or seek.</p>
  {error&&<p role="alert">Video unavailable</p>}</>
}

function Crop(){
 const [left,move]=useState(0)
 const [size,set]=useState(220)
 const [ready,load]=useState(false)
 const image=useRef(),canvas=useRef()
 const x=Math.round((480-size)*left/100)
 useEffect(()=>{
  if(ready)canvas.current.getContext('2d').drawImage(image.current,x,(260-size)/2,size,size,0,0,180,180)
 },[ready,x,size])
 return <><img ref={image} src={art[0].src} onLoad={()=>load(true)} alt="Original sunrise"/>
  <label>Horizontal crop<input type="range" value={left} onChange={e=>move(+e.target.value)}/></label>
  <label>Crop size<input type="range" min="80" max="260" value={size} onChange={e=>set(+e.target.value)}/></label>
  <canvas ref={canvas} width="180" height="180" role="img" aria-label="Square preview"/>
  <output>{size} px square · x {x}</output></>
}

export default function MediaTools({id,paused}){
 const View={'FX09-01':Gallery,'FX09-02':Lightbox,'FX09-03':Playback,'FX09-05':Crop}[id]
 return <div className="media-tools"><View paused={paused}/></div>
}
