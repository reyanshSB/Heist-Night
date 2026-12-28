import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { ask, useRoom } from './net.js';
import { PANELS } from './Panels.jsx';
import { Replay, TopRuns } from './Replay.jsx';
import { clock, ROLES } from './roles.js';

const invited = new URLSearchParams(location.search).get('join')?.toUpperCase().slice(0, 4) ?? '';

function Home() {
  const [name, setName] = useState(localStorage.getItem('heist-name') ?? '');
  const [team, setTeam] = useState('');
  const [code, setCode] = useState(invited);
  const [error, setError] = useState('');
  const [watch, setWatch] = useState(null);
  const go = async (event, data) => {
    if (!data.screen && !name.trim()) return setError('Enter your name first.');
    localStorage.setItem('heist-name', name);
    const r = await ask(event, { name: data.screen ? undefined : name, ...data });
    setError(r.ok ? '' : r.error);
    if (r.ok) history.replaceState(null, '', '/');
  };
  return (
    <main className="home">
      <header>
        <h1>Heist Night</h1>
        <p>Four friends, four phones, one museum. Nobody sees the whole picture, so start talking.</p>
      </header>
      <div className="desk">
        <label>Your name<input value={name} maxLength={16} autoComplete="nickname" onChange={(e) => setName(e.target.value)} /></label>
        <form onSubmit={(e) => { e.preventDefault(); go('join', { code }); }}>
          <label>Room code<input className="code-input" value={code} maxLength={4} autoCapitalize="characters" autoComplete="off" placeholder="ABCD" onChange={(e) => setCode(e.target.value.toUpperCase())} /></label>
          <button className="main" disabled={code.length !== 4}>Join the crew</button>
        </form>
        {!invited && (
          <form className="new" onSubmit={(e) => { e.preventDefault(); go('create', { team }); }}>
            <label>Or start a new crew<input value={team} maxLength={24} placeholder="The Night Shift" onChange={(e) => setTeam(e.target.value)} /></label>
            <div className="pair">
              <button>Create and play</button>
              <button type="button" onClick={() => go('create', { team, screen: true })}>Use as big screen</button>
            </div>
          </form>
        )}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      <TopRuns onWatch={setWatch} />
      {watch && <Replay key={watch} id={watch} />}
    </main>
  );
}

function Invite({ code }) {
  const [link, setLink] = useState(null);
  const [img, setImg] = useState(null);
  useEffect(() => {
    let live = true;
    (async () => {
      const info = await fetch('/api/info').then((r) => r.json()).catch(() => ({}));
      const local = ['localhost', '127.0.0.1'].includes(location.hostname);
      const base = info.publicUrl ?? (local && info.lan ? `${location.protocol}//${info.lan}:${location.port}` : location.origin);
      const url = `${base.replace(/\/$/, '')}/?join=${code}`;
      const png = await QRCode.toDataURL(url, { margin: 1, width: 480, color: { dark: '#1b1730', light: '#f6ead0' } });
      if (live) { setLink(url); setImg(png); }
    })();
    return () => { live = false; };
  }, [code]);
  return (
    <div className="invite">
      {img && <img src={img} alt={`QR code to join room ${code}`} width="240" height="240" />}
      <p className="room-code">{code}</p>
      {link && <p className="hint">Scan, or open {link}</p>}
    </div>
  );
}

function Lobby({ room, leave }) {
  const [error, setError] = useState('');
  const send = async (name, data) => { const r = await ask(name, data); setError(r.ok ? '' : r.error); };
  const holder = (r) => room.members.find((m) => m.roles.includes(r));
  const open = Object.keys(ROLES).filter((r) => !holder(r)).length;
  const idle = room.members.filter((m) => !m.screen && !m.roles.length);
  return (
    <main className={`lobby ${room.you.screen ? 'big' : ''}`}>
      <header><h1>{room.team}</h1><button className="quiet" onClick={leave}>Leave</button></header>
      <Invite code={room.code} />
      <section>
        <h2>{room.you.screen ? 'The crew' : 'Pick your job'}</h2>
        <ul className="jobs">
          {Object.entries(ROLES).map(([id, r]) => {
            const who = holder(id);
            const mine = room.you.roles.includes(id);
            return (
              <li key={id}><button className={`job ${id} ${who ? 'filled' : ''} ${mine ? 'mine' : ''}`} disabled={room.you.screen || (who && !mine)} aria-pressed={mine} onClick={() => send('role', { role: id })}>
                <strong>{r.name}</strong><span>{r.does}</span><em>{mine ? 'You' : who?.name ?? 'Open'}</em>
              </button></li>
            );
          })}
        </ul>
        {idle.length > 0 && <p className="hint">Still choosing: {idle.map((m) => m.name).join(', ')}</p>}
        <p className="hint">Steal the three real treasures and get back to the entrance in three minutes. Fewer than four people? Take more than one job.</p>
        <button className="main" disabled={open > 0} onClick={() => send('start')}>{open ? `${open} ${open === 1 ? 'job' : 'jobs'} still open` : 'Start the heist'}</button>
        {error && <p className="error" role="alert">{error}</p>}
      </section>
    </main>
  );
}

function Heist({ room, view }) {
  const mine = Object.keys(ROLES).filter((r) => view.roles[r]);
  const last = view.events.at(-1);
  const lives = useRef(view.lives);
  useEffect(() => { if (view.lives < lives.current) navigator.vibrate?.(300); lives.current = view.lives; }, [view.lives]);
  return (
    <main className={`heist ${mine.length ? '' : 'big'} jobs-${mine.length}`}>
      <div className="status">
        <span className={`time ${view.timeLeft < 30000 ? 'low' : ''}`}>{clock(view.timeLeft)}</span>
        <span>Loot <b>{view.loot}/{view.lootNeeded}</b></span>
        <span>Lives <b>{view.lives}</b></span>
      </div>
      <p key={`${last?.t}${last?.text}`} className={`event ${last?.kind}`} role="status">{last?.text}</p>
      {view.waitingFor.length > 0 && <p className="paused" role="alert">Paused. Waiting for {view.waitingFor.join(' and ')} to reconnect.</p>}
      {mine.length === 0 && (
        <ul className="crew">{Object.entries(ROLES).map(([id, r]) => <li key={id} className={id}><strong>{r.name}</strong>{room.members.find((m) => m.roles.includes(id))?.name}</li>)}</ul>
      )}
      <div className="panels">
        {mine.map((r) => {
          const Panel = PANELS[r];
          return <section key={r} className={`panel ${r}`}><h2>{ROLES[r].name}</h2><p className="hint">{ROLES[r].knows}</p><Panel v={view.roles[r]} /></section>;
        })}
      </div>
    </main>
  );
}

function Result({ room, view, leave }) {
  const [watch, setWatch] = useState(null);
  const won = view.phase === 'won';
  const id = watch ?? room.runId;
  return (
    <main className="result">
      <header className={won ? 'won' : 'lost'}>
        <h1>{won ? 'You got away' : 'Busted'}</h1>
        <p>{view.reason}</p>
        <p className="score">{room.score} points</p>
        <div className="pair"><button className="main" disabled={room.saving} onClick={() => ask('again')}>Play again</button><button onClick={leave}>Leave</button></div>
      </header>
      {id ? <Replay key={id} id={id} /> : <p className="hint">{room.saving ? 'Developing the footage…' : 'This run could not be saved, so there is no replay.'}</p>}
      <TopRuns refresh={room.runId} onWatch={setWatch} />
    </main>
  );
}

export default function App() {
  const { room, view, online, ready, leave } = useRoom();
  let page = null;
  if (room?.playing && view) page = view.phase === 'playing' ? <Heist room={room} view={view} /> : <Result room={room} view={view} leave={leave} />;
  else if (room) page = <Lobby room={room} leave={leave} />;
  else if (ready) page = <Home />;
  return <>{!online && <p className="offline" role="status">Connecting to the server…</p>}{page}</>;
}
