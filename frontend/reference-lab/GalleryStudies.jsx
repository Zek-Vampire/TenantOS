import React,{useEffect,useRef,useState} from 'react'
import './gallery.css'
import specs from './gallery.json'

const photos=['#226272','#863f54','#4a547d','#317561'].map((color,i)=>'data:image/svg+xml,'+encodeURIComponent(
 '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300"><rect width="480" height="300" fill="'+color+'"/><circle cx="'+(96+i*82)+'" cy="'+(76+i*18)+'" r="55" fill="#ffe6a1"/><path d="M0 250L160 '+(90+i*30)+'L320 260L420 135L480 165V300H0Z" fill="#092533"/><path d="M0 280Q240 200 480 280V300H0Z" fill="#429b93"/></svg>'))

function Player({modal,still,paused}){
 const el=useRef(),dialog=useRef()
 const [playing,set]=useState(false)
 const [error,fail]=useState(false)
 useEffect(()=>{
  const player=el.current
  if(paused)player.pause()
  return ()=>player.pause()
 },[paused])
 function play(){
  if(paused)return
  if(modal&&!dialog.current.open)dialog.current.showModal()
  el.current.play().catch(e=>{if(e.name!=='AbortError')fail(true)})
 }
 const video=<video ref={el} src="./tide.webm" muted playsInline controls preload="none" poster={photos[0]} aria-label="Silent coastal animation"
  onPlay={()=>paused?el.current.pause():set(true)} onPause={()=>set(false)}/>
 if(modal)return <><button onClick={play}><img src={photos[1]} alt=""/>Play offline preview</button>
   <dialog ref={dialog} aria-label="Offline player" onClose={()=>el.current.pause()}>{video}<button onClick={()=>dialog.current.close()}>Close player</button>{error&&<p role="alert">Playback unavailable</p>}</dialog></>
 return <div onPointerEnter={e=>{if(!still&&e.pointerType==='mouse')play()}} onPointerLeave={e=>{if(e.pointerType==='mouse')el.current.pause()}}>
  {video}<button onClick={()=>playing?el.current.pause():play()}>{playing?'Pause preview':'Play preview'}</button>
  {document.pictureInPictureEnabled&&<button onClick={()=>el.current.requestPictureInPicture().catch(()=>fail(true))}>Picture in picture</button>}
  {error&&<p role="alert">Playback unavailable</p>}</div>
}

function Tips({still}){
 const [index,set]=useState(0)
 const [ticks,step]=useState(0)
 const [hold,toggle]=useState(false)
 useEffect(()=>{
  if(still||hold)return
  const timer=setTimeout(()=>{
    if(ticks===39){set((index+1)%3);step(0)}else step(ticks+1)
  },100)
  return ()=>clearTimeout(timer)
 },[ticks,index,still,hold])
 return <><img src={photos[index]} alt=""/><p>{['Use filters to narrow results','Tab to the next field','Escape closes dialogs'][index]}</p>
  <progress aria-label="Tip duration" value={ticks} max="40"/>
  <button onClick={()=>{set((index+1)%3);step(0)}}>Next tip</button>
  {!still&&<button onClick={()=>toggle(!hold)}>{hold?'Continue tips':'Pause tips'}</button>}</>
}

function Pixel({active}){
 const canvas=useRef()
 useEffect(()=>{
  const image=new Image()
  image.onload=()=>{const c=canvas.current;c.getContext('2d').drawImage(image,0,0,c.width,c.height)}
  image.src=photos[1]
  return ()=>{image.onload=null}
 },[active])
 return <canvas ref={canvas} width={active?24:480} height={active?15:300} role="img" aria-label="Pixel landscape"/>
}

export default function GalleryStudies({item,reduce,paused}){
 const n=Number(item.id.slice(-3))
 const [index,set]=useState(0)
 const [x,move]=useState(50)
 const [loaded,ready]=useState(false)
 const [hidden,hide]=useState(document.hidden)
 useEffect(()=>{
  const sync=()=>hide(document.hidden)
  document.addEventListener('visibilitychange',sync)
  return ()=>document.removeEventListener('visibilitychange',sync)
 },[])
 const still=reduce||paused||hidden
 const pointer=[3,5,11,15].includes(n)
 const active=index%2===1
 const img=(i=0,style={})=><img key={i} alt={'Landscape '+(i+1)} src={photos[i]} style={style}/>
 const triple=fn=>[0,1,2].map(i=>img(i,fn(i)))
 const dx=x-50
 function render(){
  switch(n){
   case 1:return img(0,{clipPath:active?'inset(0)':'inset(0 42%)'})
   case 2:return triple(i=>({transitionDelay:i*80+'ms',transform:'translateY('+(active?0:80)+'%)',opacity:active?1:.35}))
   case 3:return img(1,{transform:still?'none':'skewX('+dx*.45+'deg) scale(.8)'})
   case 4:return img(2,{transform:active?'none':'rotateY(35deg) rotateZ(-9deg) scale(.78)'})
   case 5:return img(0,{width:'45%',position:'absolute',left:(still?50:x*.55+22.5)+'%',transform:'translateX(-50%)'})
   case 6:return [0,1,2,3].map(i=>img(i,{position:'absolute',width:'46%',backfaceVisibility:'hidden',transform:'rotateY('+((i-index)*90)+'deg) translateZ(78px)'}))
   case 10:return <div className="g-ratio" aria-busy={!loaded}>{index>0&&<img alt="Lake" src={photos[3]} onLoad={()=>ready(true)} style={{opacity:loaded?1:0}}/>}</div>
   case 11:return <>{img()}<span className="g-lens" style={{left:'clamp(46px,'+x+'%,calc(100% - 46px))',backgroundImage:'url("'+photos[0]+'")',backgroundPosition:x+'% center'}}/></>
   case 12:return <Pixel active={active}/>
   case 13:return <>{img(1)}<div className="g-blur" style={{opacity:active?1:0}}/></>
   case 14:return img(2,{clipPath:index%3===0?'circle(18%)':index%3===1?'circle(80%)':'inset(0 0 0 30%)',transform:index%3===2?'translateX(-12%)':'none'})
   case 15:return triple(i=>({transform:'translateY('+(still?0:-Math.max(0,35-Math.abs(x-(i*33+17))))+'px)'}))
   case 16:return [3,2,1,0].map(i=>img(i,{position:'absolute',width:'42%',transform:'translateX('+(i<index%5?55:-55)+'%) rotateY('+(i<index%5?180:0)+'deg) rotateZ('+i*3+'deg)'}))
  }
 }
 return <div className={'gallery-study study-'+n+(still?' static':'')}>
  {n===7||n===8?<Player modal={n===8} still={still} paused={paused||hidden}/>:n===9?<Tips still={still}/>:<>
   <div className="g-space" onPointerMove={e=>{
    if(!pointer||still||e.pointerType==='touch')return
    const rect=e.currentTarget.getBoundingClientRect()
    move(Math.max(0,Math.min(100,Math.round((e.clientX-rect.left)*100/rect.width))))
   }}>{render()}</div>
   {pointer?<label>Position<input type="range" value={x} onChange={e=>move(+e.target.value)}/></label>:
   <button disabled={n===10&&index>0} onClick={()=>set(index+1)}>{n===10?'Load image':n===16||n===6?'Next print':'Change view'}</button>}
  </>}
  <p>{specs[n-1].effect}</p>
 </div>
}
