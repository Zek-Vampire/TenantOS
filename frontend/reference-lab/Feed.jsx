import React, { useEffect, useState } from 'react';

const actors = ['Asha', 'Mateo', 'Imani'];
const changes = ['invited a reviewer', 'updated the logo', 'changed a role'];
function sample(id) {
  return { version: 1, id, actor: actors[id % 3], action: changes[id % 3],
    at: new Date(Date.UTC(2026, 6, 2, 10, id)).toISOString() };
}

export function mergeEvent(events, event) {
  if (event.version !== 1 || !Number.isSafeInteger(event.id) || event.id < 1 ||
    typeof event.actor !== 'string' || typeof event.action !== 'string' ||
    !Number.isFinite(Date.parse(event.at)) || events.some(row => row.id === event.id)) return events;
  return [...events, event].sort((a, b) => b.id - a.id).slice(0, 20);
}

function Entries({ events }) {
  if (!events.length) return <p>No activity for this person.</p>;
  return <ol style={{paddingInlineStart: 24}}>
    {events.map(event => <li key={event.id} style={{marginBottom:14}}>
      <strong>{event.actor}</strong> {event.action}
      <small><time dateTime={event.at}>{new Date(event.at).toLocaleString()}</time> · #{event.id}</small>
    </li>)}
  </ol>;
}

function History({ item }) {
  const [limit, show] = useState(3);
  const [actor, choose] = useState('');
  const [newest, sort] = useState(true);
  const filterable = item.id === 'FX04-07';
  const events = Array.from({length: 9}, (_, i) => sample(9-i))
    .filter(event => !actor || event.actor === actor);
  if (!newest) events.reverse();
  return <section style={{width:420}}>
    <h2>Workspace activity</h2>
    {filterable ? <label>Person<select value={actor} onChange={e=>choose(e.target.value)}>
      <option value="">Everyone</option>
      {[...actors,'Pat'].map(name=><option key={name}>{name}</option>)}
    </select></label> : <button onClick={()=>sort(!newest)}>{newest?'Oldest first':'Newest first'}</button>}
    <Entries events={events.slice(0,filterable ? events.length : limit)} />
    {!filterable && limit<events.length && <button onClick={()=>show(limit+3)}>Show more</button>}
  </section>;
}

// Deterministic in-process transport. No sockets, external credentials or API calls.
function Stream({ paused }) {
  const [events, set] = useState([sample(3), sample(1)]);
  const [mode, select] = useState('Socket');
  const [state, change] = useState('Connected');
  const [hidden, hide] = useState(document.hidden);
  const [attempt, count] = useState(0);
  const [beats, pulse] = useState(0);
  const last = events[0].id;
  const stopped = hidden || paused;
  const receive = id => set(rows => mergeEvent(rows, sample(id)));

  useEffect(() => {
    const sync = () => hide(document.hidden);
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, []);

  useEffect(() => {
    if (stopped || state === 'Expired') return;
    let timer;
    if (state === 'Retrying') {
      timer = setTimeout(() => {
        if (attempt === 0) count(1);
        else { change('Connected'); count(0); }
      }, 800 * 2 ** attempt);
    } else if (mode === 'Polling') {
      // Start the next wait only after a response has been applied.
      timer = setTimeout(() => receive(last+1), 2000);
    } else if (mode === 'Socket') {
      timer = setInterval(() => pulse(value=>value+1), 3000);
    }
    return () => { clearTimeout(timer); clearInterval(timer); };
  }, [mode, state, attempt, stopped, last]);

  return <section style={{width:460}}>
    <h2>Event delivery</h2>
    <p>Local simulation · version 1</p>
    <label>Transport<select value={mode} disabled={state==='Expired'} onChange={e=>{
      select(e.target.value); count(0); change('Connected');
    }}>{['Socket','Event stream','Polling'].map(m=><option key={m}>{m}</option>)}</select></label>
    <p role="status">{stopped?'Paused':state}{state==='Retrying'?' · stale · attempt '+(attempt+1):''}</p>
    <p>{mode==='Socket'?'Heartbeats '+beats:mode==='Polling'?'Poll every 2 seconds':'Last event ID '+last}</p>
    <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
      {state==='Connected' ? <>
        <button onClick={()=>receive(last+1)}>{mode==='Socket'?'Send update':'Deliver event'}</button>
        <button onClick={()=>receive(last)}>Replay latest</button>
        <button onClick={()=>receive(2)}>Deliver late #2</button>
        <button onClick={()=>change('Retrying')}>Disconnect</button>
        <button onClick={()=>change('Expired')}>Expire session</button>
      </> : <button onClick={()=>{count(0);change('Connected');}}>
        {state==='Expired'?'Simulate sign-in':'Reconnect now'}
      </button>}
    </div>
    <Entries events={events}/>
  </section>;
}
export const feeds = { U13: Stream, 'F9.2': History, 'FX04-07': History };
