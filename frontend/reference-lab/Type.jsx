import React,{useRef,useEffect,useState} from 'react'
import specs from './type.json'
import './type.css'

export const typeExamples=Object.fromEntries(specs.map(s=>[s.id,Type]))
const clamp=n=>Math.min(1,Math.max(0,n))
const mix=(a,b,p)=>a+(b-a)*p
const list=(n,...items)=>items.includes(n)

function glyph(n,i,count,t){
 const delay=i/Math.max(count-1,1)
 const p=clamp((t-delay*.48)/.52)
 const q=1-p
 const z=1-t
 const wave=Math.sin(t*Math.PI)
 const alt=i%2?1:-1
 const ink='var(--accent)'
 const move=(x,y)=>({transform:'translate('+x+'px,'+y+'px)'})
 switch(n){
  case 2:return {opacity:1-wave,transform:'translateY('+(-40*wave)+'px)',filter:'blur('+wave*12+'px)'}
  case 3:return {fontWeight:Math.round(300+600*p)}
  case 4:return {...move(0,q*65),opacity:p}
  case 5:case 67:return {position:'absolute',transform:'rotate('+(360*i/count+t*(n===5?90:360))+'deg) translateY(-2.35em)'}
  case 9:return {opacity:Math.abs(2*t-1)}
  case 10:return {filter:'blur('+q*10+'px)'}
  case 12:return {textShadow:wave*5+'px 0 #0099b8,'+(-5*wave)+'px 0 #da3861',...move(alt*wave*3,0)}
  case 13:return move(Math.sin(t*30+i)*wave*3,Math.cos(t*24+i)*wave*3)
  case 14:return move(0,-Math.sin(p*Math.PI)*32)
  case 15:return {transform:'translateX('+((count-1)/2-i)*q*20+'px) scale('+p+')'}
  case 16:return {...move(q*-72,0),opacity:p,display:'block'}
  case 17:return {clipPath:'inset('+z*100+'% 0 0)',...move(0,18*z)}
  case 18:return {transform:'skewX('+wave*alt*20+'deg)',color:alt>0?ink:'inherit'}
  case 19:return {transform:'scale('+mix(.94,1,t)+')',opacity:t}
  case 20:return {transform:'rotateY('+180*z+'deg)',WebkitBoxReflect:'below -0.25em linear-gradient(transparent,#0004)'}
  case 21:case 55:return {...move(0,q*(n===21?26:54)),opacity:p}
  case 22:return {opacity:Math.abs(1-2*p)}
  case 23:return {transform:'rotateX('+q*270+'deg) translateY('+q*18+'px)'}
  case 24:return {transform:'scale('+(1+.65*z)+')',opacity:t}
  case 25:return {opacity:p,clipPath:'inset(0 '+q*100+'% 0 0)'}
  case 26:return {...move(0,(t<.5?-1:1)*wave*34),opacity:1-wave}
  case 27:return {transform:'scale('+(1+(t<.5?1:-1)*wave*.4)+')',opacity:1-wave}
  case 29:return move(0,-18*z)
  case 30:return move(-24*z,0)
  case 31:return {filter:'blur('+z*5+'px)',opacity:t}
  case 32:return {...move(alt*45*q,alt*15*q),opacity:p}
  case 75:return move(0,55*Math.cos(p*13)*q*q)
  case 33:return {transform:'scale('+(1-Math.cos(10*p)*q*q)+')'}
  case 35:return {WebkitTextStroke:'1px '+ink,color:'transparent',clipPath:'inset(0 '+z*100+'% 0 0)'}
  case 34:return move(0,Math.sin(t*2*Math.PI)*20)
  case 73:return {transform:'rotateX('+180*wave+'deg)'}
  case 36:return {transform:'translate('+Math.sin(i*7)*wave*110+'px,'+Math.cos(i)*wave*60+'px) rotate('+t*alt*55+'deg)',opacity:1-wave}
  case 37:case 68:return {transform:'perspective(260px) rotate'+(n===37?'Y':'X')+'('+q*180+'deg)'}
  case 38:return move(z*180,0)
  case 39:return {...move(0,-q*55),opacity:p}
  case 42:return {transform:'rotate('+alt*q*32+'deg) translateY('+(-27*Math.sin(p*Math.PI))+'px)',opacity:p}
  case 43:case 69:return {opacity:p,transform:'translateY('+q*22+'px) skewX('+q*alt*(n===43?15:40)+'deg)'}
  case 45:case 46:case 47:case 48:return {fontFamily:'monospace',filter:'contrast(2)',clipPath:'inset(0 0 '+(100-Math.round(p*6)*100/6)+'% 0)',backgroundImage:'repeating-linear-gradient(0deg,currentColor 0 2px, transparent 2px 3px)',backgroundClip:'text',WebkitTextFillColor:'transparent'}
  case 51:return {letterSpacing:'.16em',fontSize:'.55em',textShadow:wave*4+'px 5px 5px #0005'}
  case 52:return {backgroundImage:'radial-gradient(currentColor 1.5px,transparent 2px)',backgroundPosition:p*20+'px 0',backgroundSize:'5px 5px',backgroundClip:'text',WebkitTextFillColor:'transparent'}
  case 53:return {textShadow:[1,2,3].map(j=>-wave*j*6+'px 0 #348ecc44').join(',')}
  case 59:return {transform:'rotate('+wave*alt*12+'deg)',textShadow:'3px 3px #ed9447'}
  case 60:return {clipPath:'polygon(0 0,'+p*130+'% 0,'+(p*130-30)+'% 100%,0 100%)'}
  case 63:return {transform:'scaleY('+(1+wave*Math.sin(i+t*8)*.58)+')'}
  case 64:return {textShadow:wave*9+'px '+wave*9+'px #6096ca77'}
  case 65:case 77:return {filter:'blur('+wave*(n===65?8:4)+'px)',letterSpacing:wave*.18+'em'}
  case 66:return {textShadow:'0 0 '+wave*14+'px #e19618',color:i%3===0?ink:undefined}
  case 70:return {clipPath:'inset(0 0 '+q*100+'% 0)'}
  case 76:return {fontWeight:Math.round(100+800*(.5+.5*Math.cos(t*6+i*.45)))}
  case 79:return {textShadow:'0 '+wave*38+'px #30908877,0 '+wave*-38+'px #30908877'}
  case 80:return {filter:'blur('+z*16+'px)',opacity:t}
  case 81:return {transform:'translateY('+alt*q*55+'px)', '--offset':(alt*q*26)+'px'}
  case 83:return {transform:'rotate('+q*80+'deg) translateY('+q*45+'px)',opacity:p}
  default:return {}
 }
}

function Texture({t}){
 const canvas=useRef()
 useEffect(()=>{
  const ctx=canvas.current.getContext('2d')
  ctx.clearRect(0,0,720,180)
  ctx.font='bold 150px sans-serif'
  ctx.fillText('TIDES',100,145)
  const pixels=ctx.getImageData(0,0,720,180).data
  ctx.clearRect(0,0,720,180)
  ctx.font='11px monospace'
  ctx.fillStyle='#26a194'
  for(let y=0;y<180;y+=11)for(let x=0;x<720;x+=8){
    if(pixels[(y*720+x)*4+3])ctx.fillText('+#@%.'[(x+y+Math.floor(t*30))%5],x,y)
  }
 },[t])
 return <canvas width="720" height="180" ref={canvas} style={{width:'100%'}}/>
}

function VideoType({t}){
 const video=useRef()
 const canvas=useRef()
 useEffect(()=>{
   const clip=video.current
   const ctx=canvas.current.getContext('2d')
   const paint=()=>{
     ctx.clearRect(0,0,480,160)
     ctx.font='bold 150px sans-serif'
     ctx.fillStyle='#21837a'
     ctx.fillText('Tides',36,134)
     if(clip.readyState>=2){
       ctx.globalCompositeOperation='source-in'
       ctx.drawImage(clip,0,0)
       ctx.globalCompositeOperation='source-over'
     }
   }
   const seek=()=>{clip.currentTime=t*1.36}
   clip.onloadedmetadata=seek
   clip.onseeked=paint
   if(clip.readyState)seek()
   paint()
   return ()=>{clip.onloadedmetadata=null;clip.onseeked=null}
 },[t])
 return <><video hidden muted playsInline preload="auto" ref={video} src={new URL('./tide.webm',import.meta.url).href}/>
   <canvas width="480" height="160" style={{width:'100%',maxWidth:480}} ref={canvas}/></>
}

function Type({item,paused,reduce}){
 const n=Number(item.id.slice(-3))
 const [t,scrub]=useState(1)
 const [play,start]=useState(false)
 const [system,set]=useState(()=>matchMedia('(prefers-reduced-motion: reduce)').matches)
 const reduced=system||reduce
 useEffect(()=>{
   const m=matchMedia('(prefers-reduced-motion: reduce)')
   const listener=()=>set(m.matches)
   m.addEventListener('change',listener)
   return ()=>m.removeEventListener('change',listener)
 },[])
 useEffect(()=>{
   if(reduced){start(false);scrub(1);return}
   if(!play||paused)return
   let frame,last
   const tick=now=>{
     const step=last===undefined?0:Math.min(48,now-last)/1400
     last=now
     scrub(value=>clamp(value+step))
     frame=requestAnimationFrame(tick)
   }
   frame=requestAnimationFrame(tick)
   return ()=>cancelAnimationFrame(frame)
 },[play,paused,reduced])
 useEffect(()=>{if(t>=1)start(false)},[t])
 const scroll=list(n,25,78,80,82,83)
 const words=list(n,16,22,46,47,48)
 let text=words?'Tides at dawn':'Tides'
 if(n===47)text='Tides turn at dawn. Waves wash over the rocks.'
 if(n===22)text=['Tides','at','dawn'].map((word,i)=>t>.26+i*.24?word:['Waves','at','dusk'][i]).join(' ')
 if(list(n,5,67))text='TIDES • SEA • '
 if(n===6)text=String(Math.round(1200*t))
 if(n===7)text=['Tide','Wind','Sea'][Math.min(2,Math.floor(t*3))]
 if(list(n,9,26,27,34,65,73,77))text=t<.5?'Dunes':'Tides'
 if(n===62)text=[...text].map((c,i)=>String.fromCharCode(c.charCodeAt(0)+Math.round(15*(1-t)*(i+1)))).join('')
 if(n===74)text=[...text].map((c,i)=>t>=[.6,.8,.2,1,.4][i]?c:'*+#?'[(i+Math.floor(t*36))%4]).join('')
 if(n===11)text=[...text].map((c,i)=>i/5+.15<t?c:'ZXV#%&403'[(i+Math.floor(t*25))%9]).join('')
 if(n===44)text='Tides'.slice(0,Math.floor(t*5))+'▌'
 if(n===71)text=t<.5?'Tides'.slice(0,Math.ceil(t*10)):'Tides rise'.slice(0,5+Math.floor((t-.5)*10))
 if(n===40)text=text.slice(0,Math.ceil(t*5))+(t<1?'|':'')
 const pieces=words?text.split(' '):[...text]
 const style={'--t':t}
 if(list(n,1,28,49,50,56,57,58,72))Object.assign(style,{
  backgroundImage:n===58?'radial-gradient(ellipse,#18a79c,#8549ca,#18585f)':n===49?'repeating-linear-gradient(45deg,#217fa0 0 12px,#c24968 12px 24px)':list(n,28,57)?'linear-gradient(100deg,#556280 42%,#51ddd2,#556280 58%)':'linear-gradient(110deg,#117b85,#a94884,#536fee,#117b85)',
  backgroundSize:'320% 160%',backgroundPosition:t*100+'% 50%',backgroundClip:'text',color:'transparent'})
 if(n===50)Object.assign(style,{backgroundImage:'linear-gradient('+t*180+'deg,#239283,#784acd)',backgroundSize:'100% 100%'})
 if(n===56)Object.assign(style,{backgroundImage:'radial-gradient(circle at '+t*100+'% 50%,#fc7634,#3469bf 62%)',backgroundSize:'100% 100%'})
 if(n===57)Object.assign(style,{backgroundImage:'linear-gradient(75deg,#18537a 42%,#b6eeff 44%,#18537a 46%,#fff 50%,#18537a 54%)',backgroundPosition:(1-t)*100+'% 50%'})
 if(list(n,8,41,61,82))Object.assign(style,{background:'linear-gradient(#efb33588,#efb33588) left bottom / '+t*100+'% '+(n===8?'4px':n===41?'2px':'76%')+' no-repeat',borderBottom:n===8?'2px solid currentColor':''})
 if(n===73)style.perspective='320px'
 if(n===48)Object.assign(style,{background:'var(--ink)',color:'var(--paper)'})
 return <>
   <div className={'specimen t'+n} role="img" aria-label={item.title+' sample. Tides'}>
     {n===78?<svg viewBox="0 0 300 110" width="95%">
       <defs><clipPath id="tide-window"><path d={'M0 110V'+(110-t*110)+'l300 -16V110Z'}/></clipPath></defs>
       <text x="150" y="92" fontSize="100" textAnchor="middle" fill="currentColor" clipPath="url(#tide-window)">Tides</text>
     </svg>:n===72?<VideoType t={t}/>:n===54?<Texture t={t}/>:<div className="letters" style={style} onMouseEnter={()=>{if(n===41&&!reduced){scrub(0);start(true)}}}>
       {pieces.map((part,i)=><span key={i} data-letter={part} style={glyph(n,i,pieces.length,t)}>{part}{words?' ':''}</span>)}
       {n===66&&<sup style={{opacity:Math.sin(t*Math.PI)}}>✦</sup>}
     </div>}
   </div>
   {scroll&&<div tabIndex={0} className="scrollType" onScroll={e=>{
      if(!paused&&!reduced){start(false);scrub(e.currentTarget.scrollTop/220)}
   }}><div>Scroll to reveal ↓</div></div>}
   <label>Timeline<input type="range" min="0" max="100" value={Math.round(t*100)} onChange={e=>{start(false);scrub(Number(e.target.value)/100)}}/></label>
   <button disabled={reduced} onClick={()=>{if(t>=1)scrub(0);start(!play)}}>{reduced?'Manual preview':play?'Hold':'Play'}</button>
   <span aria-hidden="true">{Math.round(t*100)}%</span>
 </>
}
