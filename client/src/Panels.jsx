import { useCallback, useEffect, useRef, useState } from 'react';
import { act } from './net.js';
import { Board, Guard, MapTiles, Thief, Tile } from './Board.jsx';

const KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right' };
const secs = (ms) => Math.ceil(ms / 1000);

function Pad() {
  const held = useRef([]);
  const send = () => act('hold', { dir: held.current.at(-1) ?? null });
  const press = useCallback((dir) => { if (!held.current.includes(dir)) { held.current.push(dir); send(); } }, []);
  const release = useCallback((dir) => { if (held.current.includes(dir)) { held.current = held.current.filter((d) => d !== dir); send(); } }, []);
  useEffect(() => {
    const key = (e) => KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    const down = (e) => { const d = key(e); if (d && !e.metaKey && !e.ctrlKey) { e.preventDefault(); press(d); } };
    const up = (e) => { const d = key(e); if (d) release(d); };
    const stop = () => { if (held.current.length) { held.current = []; send(); } };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', stop);
    return () => { stop(); window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', stop); };
  }, [press, release]);
  return (
    <div className="pad">
      {['up', 'left', 'right', 'down'].map((d) => (
        <button key={d} className={`pad-${d}`} aria-label={`Move ${d}`} onContextMenu={(e) => e.preventDefault()}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); press(d); }}
          onPointerUp={() => release(d)} onPointerCancel={() => release(d)} onLostPointerCapture={() => release(d)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5l8 12H4z" /></svg>
        </button>
      ))}
    </div>
  );
}

function Keypad({ door }) {
  const [code, setCode] = useState('');
  const add = useCallback((n) => setCode((c) => (c.length < 3 ? c + n : c)), []);
  useEffect(() => {
    if (code.length < 3) return undefined;
    act('code', { code });
    const t = setTimeout(() => setCode(''), 350);
    return () => clearTimeout(t);
  }, [code]);
  useEffect(() => {
    const down = (e) => { if (/^\d$/.test(e.key)) add(e.key); else if (e.key === 'Backspace') setCode((c) => c.slice(0, -1)); };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [add]);
  return (
    <div className="keypad">
      <p><strong>Door {door}</strong> <span className="digits">{code.padEnd(3, '·')}</span></p>
      <div className="keys">{[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((n) => <button key={n} onClick={() => add(String(n))}>{n}</button>)}</div>
    </div>
  );
}

function ThiefPanel({ v }) {
  useEffect(() => {
    const down = (e) => { if ((e.key === ' ' || e.key === 'e') && !e.repeat) { e.preventDefault(); act('grab'); } };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, []);
  return (
    <div className="thief-panel">
      <Board box={[v.x - 2, v.y - 2, 5, 5]} label="The few steps around you">
        {v.tiles.map((t) => <Tile key={`${t.x},${t.y}`} {...t} lasersOn={v.lasersOn} />)}
        {v.guards.map((g, i) => <Guard key={i} g={g} />)}
        <Thief {...v} />
      </Board>
      <div className="thief-controls">
        <Pad />
        {v.door ? <Keypad key={v.door} door={v.door} />
          : <button className="grab" disabled={!v.caseHere} onClick={() => act('grab')}>{v.caseHere ? 'Open this case' : 'No case here'}</button>}
      </div>
    </div>
  );
}

function NavigatorPanel({ v }) {
  return (
    <>
      <Board box={[0, 0, v.map[0].length, v.map.length]} label="Museum floor plan">
        <MapTiles map={v.map} open={v.open} taken={v.cases.filter((c) => c.taken).map((c) => c.n)} />
        <Thief {...v.thief} />
      </Board>
      <ol className="names">{v.cases.map((c) => <li key={c.n} className={c.taken ? 'gone' : ''}><b>{c.n}</b> {c.name}</li>)}</ol>
      <p className="hint">Letters are locked doors. Red lines are lasers. Ask the Hacker which treasures are real.</p>
    </>
  );
}

function WatcherPanel({ v }) {
  const ready = v.radioIn <= 0;
  return (
    <>
      <Board box={[0, 0, v.w, v.h]} label="Security cameras">
        <defs><pattern id="grid" width="1" height="1" patternUnits="userSpaceOnUse"><path d="M1 0H0V1" className="gridline" /></pattern></defs>
        <rect width={v.w} height={v.h} className="camera" /><rect width={v.w} height={v.h} fill="url(#grid)" />
        {v.guards.flatMap((g, i) => g.sees.map(([x, y]) => <rect key={`${i},${x},${y}`} x={x} y={y} width="1" height="1" className="seen" />))}
        <Thief {...v.thief} />
        {v.guards.map((g, i) => <Guard key={i} g={g} label={`Radio guard ${i + 1}`} onClick={() => act('radio', { guard: i })} />)}
      </Board>
      <p className={`tool ${ready ? 'ready' : ''}`}>{ready ? 'Radio ready. Tap a guard to distract them for 4 seconds.' : `Radio ready in ${secs(v.radioIn)}s`}</p>
    </>
  );
}

function HackerPanel({ v }) {
  return (
    <div className="hacker-tools">
      <section>
        <h3>Door codes <span className={v.codesIn < 6000 ? 'soon' : ''}>change in {secs(v.codesIn)}s</span></h3>
        <ul className="codes">{v.codes.map((d) => <li key={d.id} className={d.open ? 'gone' : ''}><b>{d.id}</b><span>{d.open ? 'open' : d.code}</span></li>)}</ul>
      </section>
      <section>
        <h3>Steal these. The rest are fakes.</h3>
        <ul className="targets">{v.targets.map((t) => <li key={t.name} className={t.taken ? 'gone' : ''}>{t.name}</li>)}</ul>
      </section>
      <button className="cut" disabled={v.lasersIn > 0} onClick={() => act('lasers')}>
        {v.lasersOff > 0 ? `Lasers down for ${secs(v.lasersOff)}s` : v.lasersIn > 0 ? `Laser cut ready in ${secs(v.lasersIn)}s` : 'Cut the lasers for 5 seconds'}
      </button>
    </div>
  );
}

export const PANELS = { thief: ThiefPanel, navigator: NavigatorPanel, watcher: WatcherPanel, hacker: HackerPanel };
