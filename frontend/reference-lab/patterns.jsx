import {layouts} from './Layouts.jsx'
import {feeds} from './Feed.jsx'
import {typeExamples} from './Type.jsx'
import {navigation} from './Navigation.jsx'
import {surfaces} from './Surfaces.jsx'
import {controls} from './Controls.jsx'
import {buttons} from './Buttons.jsx'
import React,{useEffect,useState,useRef} from 'react'

function Account({item,paused}){
  const id=item.id
  const [visible,show]=useState(false)
  const [backup,toggle]=useState(false)
  const [pending,busy]=useState(false)
  const [error,fail]=useState('')
  const [message,report]=useState('')
  const [seconds,count]=useState(5)
  const [expired,expire]=useState(false)
  const timer=useRef()
  useEffect(()=>()=>clearTimeout(timer.current),[])
  useEffect(()=>{
    if(id!=='FA4'||paused||!seconds)return
    const ticker=setTimeout(()=>count(seconds-1),1000)
    return ()=>clearTimeout(ticker)
  },[seconds,id,paused])
  function submit(e){
    e.preventDefault()
    if(pending)return
    const form=e.currentTarget
    const values=new FormData(form)
    fail('')
    report('')
    if(id==='FA5'){
      expire(!expired)
      report(expired?'Session restored. Review your draft.':'Session expired. Your unsent draft is still here.')
      return
    }
    if(id==='FA2'&&values.get('pass')!==values.get('confirm'))return fail('Passwords must match.')
    if(id==='FA6'&&values.get('name').trim().length<2)return fail('Enter at least two characters.')
    const denied=id==='FA1'&&values.get('pass')!=='example!'
    busy(true)
    timer.current=setTimeout(()=>{
      busy(false)
      if(denied)return fail('Check the sign-in details and try again.')
      report(({FA1:'Signed in locally.',FA2:'Registration simulated.',FA3:'If eligible, you will receive instructions.',FA4:'Verification simulated.',FA6:'Profile update simulated.'})[id]||'Submitted locally.')
    },400)
  }
  return <form onSubmit={submit} autoComplete="off">
    <small>Local simulation · use invented values only</small>
    {id==='FA5'?<label>Draft<textarea readOnly={expired}/></label>:id==='FA4'?<>
      <label>{backup?'Backup code':'One-time code'}<input key={String(backup)} required inputMode={backup?'text':'numeric'} autoComplete="one-time-code" pattern={backup?'[a-zA-Z0-9]{8}':'[0-9]{6}'}/></label>
      <small>{backup?'Eight letters or numbers. Contact your administrator if lost.':'Enter six digits.'}</small>
      <button type="button" onClick={()=>{toggle(!backup); report('')}}>{backup?'Use one-time code':'Use backup code'}</button>
      <button type="button" disabled={seconds>0} onClick={()=>{count(5);report('Resend simulated.')}}>Resend{seconds?' in '+seconds+'s':''}</button>
    </>:<>
      {id==='FA6'&&<label>Display name<input name="name" required minLength={2} aria-describedby={error?'issue':undefined}/></label>}
      <label>Email<input type="email" required/></label>
      {id!=='FA3'&&<>
        <small>{id==='FA1'?'Use example! to simulate success.':'Use eight or more characters.'}</small>
        <label>{id==='FA6'?'Re-enter password':'Password'}<input type={visible?'text':'password'} name="pass" autoComplete={id==='FA2'?'new-password':'current-password'} minLength={id==='FA1'?1:8} required/></label>
        <button type="button" aria-pressed={visible} onClick={()=>show(!visible)}>{visible?'Hide password':'Show password'}</button>
      </>}
      {id==='FA2'&&<label>Confirm password<input required name="confirm" type="password" autoComplete="new-password" aria-describedby={error?'issue':undefined}/></label>}
      {id==='FA6'&&<label><input type="checkbox" required/>Confirm profile changes</label>}
      {id==='FA1'&&<a href="#FA3">Reset password</a>}
    </>}
    {error&&<div role="alert" id="issue">{error}</div>}
    <button type="submit" disabled={pending}>{pending?'Checking…':id==='FA5'?(expired?'Simulate sign-in':'Expire session'):'Simulate '+item.title.toLowerCase()}</button>
    <output>{message}</output>
  </form>
}

export const examples=Object.fromEntries(['FA1','FA2','FA3','FA4','FA5','FA6','F11.1'].map(id=>[id,Account]))

Object.assign(examples,buttons)

Object.assign(examples,controls)

Object.assign(examples,surfaces)

Object.assign(examples,navigation)

Object.assign(examples,typeExamples)

// Keep the visual engines out of the initial account preview.
function deferred(load,group){
 const Scene=React.lazy(async()=>({default:(await load())[group]}))
 return function Preview(props){
   return <React.Suspense fallback={<p role="status">Loading preview…</p>}>
     <Scene {...props}/>
   </React.Suspense>
 }
}
const field=deferred(()=>import('./Field.jsx'),'Field')
const hero=deferred(()=>import('./Heroes.jsx'),'Hero')
for(const [chapter,count,view] of [[6,47,field],[7,24,field],[8,16,hero]]){
 for(let i=1;i<=count;i++)examples['R0'+chapter+'-'+String(i).padStart(3,'0')]=view
}

Object.assign(examples, feeds)

const foundation=deferred(()=>import('./Foundations.jsx'),'default')
for(const id of ['F1.1','F1.2','F1.3','F2.1','F2.2'])examples[id]=foundation

Object.assign(examples,layouts)

for(const id of ['F5.1','F5.2','F5.3','F5.4','F5.5','F5.6'])examples[id]=foundation

for(const id of ['F6.1','F6.2','F6.3','F6.4','F6.5'])examples[id]=foundation

for(const id of ['F9.3','FX05-01'])examples[id]=foundation

for(const id of ['F10.1','F10.2','F10.3'])examples[id]=foundation

for(const id of ['F15.1','F15.2'])examples[id]=foundation

for(const id of ['F16.1','F16.2','F16.3','F16.4'])examples[id]=foundation

for(const id of ["FX01-01","FX01-04","FX01-05","FX01-06","FX01-07"])examples[id]=foundation

for(const id of ["FX02-01","FX02-02","FX02-03","FX02-04","FX02-05","FX02-06","FX02-07","FX02-09"])examples[id]=foundation

for(const id of ["FX03-01","FX03-02","FX03-03","FX03-04","FX03-05","FX03-06","FX03-07"])examples[id]=foundation

for(const id of ["FX04-01","FX04-02","FX04-04","FX04-05","FX04-06","FX04-08"])examples[id]=foundation

for(const id of ["FX05-02","FX05-03","FX05-04","FX05-05","FX05-06"])examples[id]=foundation

for(const id of ["FX06-01","FX06-02","FX06-03","FX06-04","FX06-05","FX06-06"])examples[id]=foundation

for(const id of ["FX07-03","FX07-04","FX07-05"])examples[id]=foundation

for(const id of ["FX08-01","FX08-02","FX08-03","FX08-04","FX08-05"])examples[id]=foundation

for(const id of ["FX09-01","FX09-02","FX09-03","FX09-05"])examples[id]=foundation

for(const id of ["FX10-01","FX10-02","FX10-03","FX10-04","FX10-05","FX10-06","FX10-07"])examples[id]=foundation

const scrollStudy=deferred(()=>import('./Scroll.jsx'),'default')
for(let i=1;i<=21;i++)examples['R09-'+String(i).padStart(3,'0')]=scrollStudy

const labR10=deferred(()=>import('./GalleryStudies.jsx'),'default')
for(let i=1;i<=16;i++)examples['R10-'+String(i).padStart(3,'0')]=labR10

const labR11=deferred(()=>import('./PointerStudies.jsx'),'default')
for(let i=1;i<=21;i++)examples['R11-'+String(i).padStart(3,'0')]=labR11

const labR12=deferred(()=>import('./VectorStudies.jsx'),'default')
for(let i=1;i<=20;i++)examples['R12-'+String(i).padStart(3,'0')]=labR12

const labR13=deferred(()=>import('./Onboarding.jsx'),'default')
for(let i=1;i<=19;i++)examples['R13-'+String(i).padStart(3,'0')]=labR13

const labR14=deferred(()=>import('./StatusStudies.jsx'),'default')
for(let i=1;i<=24;i++)examples['R14-'+String(i).padStart(3,'0')]=labR14

const labR15=deferred(()=>import('./DataStudies.jsx'),'default')
for(let i=1;i<=17;i++)examples['R15-'+String(i).padStart(3,'0')]=labR15

const labR16=deferred(()=>import('./Widgets.jsx'),'default')
for(let i=1;i<=59;i++)examples['R16-'+String(i).padStart(3,'0')]=labR16

const labR17=deferred(()=>import('./ChatStudies.jsx'),'default')
for(let i=1;i<=12;i++)examples['R17-'+String(i).padStart(3,'0')]=labR17

const labR18=deferred(()=>import('./Devices.jsx'),'default')
for(let i=1;i<=10;i++)examples['R18-'+String(i).padStart(3,'0')]=labR18

const labR19=deferred(()=>import('./Geometry.jsx'),'default')
for(let i=1;i<=29;i++)examples['R19-'+String(i).padStart(3,'0')]=labR19

const labR20=deferred(()=>import('./LightStudies.jsx'),'default')
for(let i=1;i<=30;i++)examples['R20-'+String(i).padStart(3,'0')]=labR20

const labR21=deferred(()=>import('./Simulation.jsx'),'default')
for(let i=1;i<=21;i++)examples['R21-'+String(i).padStart(3,'0')]=labR21

const combined=deferred(()=>import('./Compositions.jsx'),'default')
for(const id of ['RX1','RX2','RX3','RX4'])examples[id]=combined
