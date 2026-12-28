// One SVG floor used by every role. It only draws what it is given.
const angle = (g) => (Math.atan2(g.dy, g.dx) * 180) / Math.PI;

export function Guard({ g, onClick, label }) {
  return (
    <g className={`guard ${g.radio ? 'radio' : ''}`} style={{ transform: `translate(${g.x + 0.5}px, ${g.y + 0.5}px)` }} onClick={onClick}
      {...(onClick && { role: 'button', tabIndex: 0, 'aria-label': label, onKeyDown: (e) => (e.key === 'Enter' || e.key === ' ') && onClick() })}>
      {onClick && <circle r="1.3" fill="transparent" />}
      <circle r="0.42" className="guard-body" />
      <path d="M0.1 -0.24 L0.4 0 L0.1 0.24z" className="guard-nose" transform={`rotate(${angle(g)})`} />
      {g.radio && <text y="-0.6" className="tag">on radio</text>}
    </g>
  );
}

export const Thief = ({ x, y, safe }) => (
  <g className={`thief ${safe ? 'safe' : ''}`} style={{ transform: `translate(${x + 0.5}px, ${y + 0.5}px)` }}>
    <circle r="0.4" /><rect x="-0.4" y="-0.18" width="0.8" height="0.24" className="mask" />
  </g>
);

export function Tile({ x, y, c, lasersOn = true, number }) {
  const mid = { x: x + 0.5, y: y + 0.5 };
  if (c === '#') return <rect x={x} y={y} width="1.02" height="1.02" className="wall" />;
  return (
    <g>
      <rect x={x} y={y} width="1.02" height="1.02" className="floor" />
      {c === 'X' && <><rect x={x + 0.08} y={y + 0.08} width="0.84" height="0.84" rx="0.15" className="exit" /><text {...mid} className="tile-text dark">IN</text></>}
      {/[A-E]/.test(c) && <><rect x={x} y={y} width="1" height="1" className="door" /><text {...mid} className="tile-text dark">{c}</text></>}
      {c === '/' && <rect x={x} y={y} width="0.18" height="1" className="door" />}
      {c === 'l' && <path d={`M${x + 0.5} ${y} v1 M${x + 0.25} ${y} v1 M${x + 0.75} ${y} v1`} className={`laser ${lasersOn ? '' : 'off'}`} />}
      {/[1-6?]/.test(c) && <><rect x={x + 0.08} y={y + 0.08} width="0.84" height="0.84" rx="0.12" className="case" /><text {...mid} className="tile-text dark">{number ?? c}</text></>}
    </g>
  );
}

export function Board({ box, label, children }) {
  return <svg className="board" viewBox={box.join(' ')} role="img" aria-label={label}>{children}</svg>;
}

export function MapTiles({ map, open = [], taken = [], lasersOn }) {
  return map.flatMap((row, y) => [...row].map((c, x) => {
    const shown = open.includes(c) ? '/' : /[1-6]/.test(c) && taken.includes(Number(c)) ? '.' : c;
    return <Tile key={`${x},${y}`} x={x} y={y} c={shown} lasersOn={lasersOn} />;
  }));
}
