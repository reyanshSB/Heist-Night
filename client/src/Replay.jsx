import { useEffect, useState } from 'react';
import { Board, Guard, MapTiles, Thief } from './Board.jsx';
import { clock, ROLES } from './roles.js';

export function Replay({ id }) {
  const [run, setRun] = useState(null);
  const [error, setError] = useState(false);
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(4);
  useEffect(() => {
    let live = true;
    fetch(`/api/runs/${id}`).then((r) => (r.ok ? r.json() : Promise.reject())).then((r) => live && setRun(r)).catch(() => live && setError(true));
    return () => { live = false; };
  }, [id]);
  const last = run ? run.replay.frames.length - 1 : 0;
  useEffect(() => {
    if (!playing || !run) return undefined;
    const t = setInterval(() => setI((n) => Math.min(last, n + 1)), 200 / speed);
    return () => clearInterval(t);
  }, [playing, run, last, speed]);
  if (error) return <p className="hint">This replay could not be loaded.</p>;
  if (!run) return <p className="hint">Loading the replay…</p>;

  const { map, frames, events, cases } = run.replay;
  const f = frames[i];
  const taken = [...f.c].map(Number);
  const event = events.filter((e) => e.t <= f.t).at(-1);
  const done = i >= last;
  return (
    <section className="replay">
      <h2>What really happened</h2>
      <Board box={[0, 0, map[0].length, map.length]} label="Replay of the heist on the full map">
        <MapTiles map={map} open={[...f.d]} taken={taken} lasersOn={!!f.l} />
        {f.g.map(([x, y, dx, dy], n) => <Guard key={n} g={{ x, y, dx, dy }} />)}
        <Thief x={f.p[0]} y={f.p[1]} />
      </Board>
      <p className={`caption ${event?.kind ?? ''}`}>{event?.text}</p>
      <div className="scrub">
        <button onClick={() => { if (done) { setI(0); setPlaying(true); } else setPlaying(!playing); }}>{done ? 'Replay' : playing ? 'Pause' : 'Play'}</button>
        <input type="range" min="0" max={last} value={i} aria-label="Replay position" onChange={(e) => { setI(Number(e.target.value)); setPlaying(false); }} />
        <span>{clock(f.t)}</span>
        <button onClick={() => setSpeed(speed === 8 ? 1 : speed * 2)} aria-label={`Speed ${speed} times`}>{speed}×</button>
      </div>
      <ol className="names">{cases.map((c) => <li key={c.n} className={c.real ? 'real' : ''}><b>{c.n}</b> {c.name}{c.real ? '' : ' (fake)'}</li>)}</ol>
      <p className="hint">{(run.crew ?? []).map((c) => `${c.name}: ${ROLES[c.role]?.name}`).join(', ')}</p>
    </section>
  );
}

export function TopRuns({ onWatch, refresh }) {
  const [runs, setRuns] = useState(null);
  useEffect(() => { fetch('/api/runs').then((r) => r.json()).then(setRuns).catch(() => setRuns([])); }, [refresh]);
  if (!runs) return null;
  return (
    <section className="top">
      <h2>Best crews</h2>
      {runs.length === 0 ? <p className="hint">Nobody has got away with it yet.</p> : (
        <ol>{runs.map((r) => (
          <li key={r.id}><span><strong>{r.team}</strong><small>{[...new Set((r.crew ?? []).map((c) => c.name))].join(', ')}</small></span>
            <b>{r.score}</b><button onClick={() => onWatch(r.id)}>Watch</button></li>
        ))}</ol>)}
    </section>
  );
}
