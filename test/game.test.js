import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, RULES, ROLES, DIRS } from '../server/game.js';
import { MAP, GUARD_ROUTES } from '../server/level.js';

function seeded(seed) {
  return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
}
const noGuards = (g) => { g.guards = []; return g; };
const move = (g, dir) => { g.act(['thief'], { type: 'hold', dir }); g.act(['thief'], { type: 'hold', dir: null }); for (let i = 0; i < 3; i++) g.tick(50); };

test('the map is a rectangle and guards only walk on open floor', () => {
  assert.ok(MAP.every((r) => r.length === MAP[0].length));
  assert.equal(GUARD_ROUTES.length, new Game().guards.length);
  for (const g of new Game().guards) for (const [x, y] of g.path) assert.equal(MAP[y][x], '.', `${x},${y}`);
});

test('walls and locked doors block the thief; the right code opens a door', () => {
  const g = noGuards(new Game(seeded(1)));
  g.thief = { x: 3, y: 7 };
  move(g, 'up');
  assert.deepEqual(g.thief, { x: 3, y: 7 });
  g.act(['thief'], { type: 'code', code: g.doors[0].code });
  move(g, 'up');
  assert.deepEqual(g.thief, { x: 3, y: 6 });
});

test('a wrong code costs 5 seconds and codes change', () => {
  const g = noGuards(new Game(seeded(2)));
  g.thief = { x: 3, y: 7 };
  const old = g.doors.map((d) => d.code).join();
  const bad = g.doors[0].code === '111' ? '222' : '111';
  const before = g.timeLeft;
  g.act(['thief'], { type: 'code', code: bad });
  assert.equal(before - g.timeLeft, RULES.wrongCode);
  for (let i = 0; i < RULES.codeLife / 50; i++) g.tick(50);
  assert.notEqual(g.doors.map((d) => d.code).join(), old);
});

test('players can only use the tools of their own role', () => {
  const g = noGuards(new Game());
  g.act(['navigator'], { type: 'hold', dir: 'up' });
  g.act(['thief'], { type: 'lasers' });
  g.act(['hacker'], { type: 'radio', guard: 0 });
  g.act(['thief'], { type: 'hold', dir: 'constructor' });
  g.act(['thief'], null);
  assert.equal(g.held, null);
  assert.ok(g.lasersOn);
  assert.equal(g.radioReady, 0);
});

test('each role sees only its own secrets', () => {
  const g = new Game(seeded(3));
  const view = Object.fromEntries(ROLES.map((r) => [r, JSON.stringify(g.roleView(r))]));
  const code = `"${g.doors[0].code}"`;
  assert.ok(view.hacker.includes(code));
  for (const r of ['thief', 'navigator', 'watcher']) assert.ok(!view[r].includes(code));
  assert.ok(!view.navigator.includes('real'));
  assert.ok(!view.navigator.includes('guards'));
  assert.ok(!view.watcher.includes('map'));
  assert.equal(g.roleView('thief').guards.length, 0);
  assert.equal(g.roleView('thief').tiles.length <= 25, true);
  assert.ok(!JSON.stringify(g.publicView()).includes(code));
});

test('being seen costs a life, and three times ends the heist', () => {
  const g = new Game();
  for (let n = 1; n <= 3; n++) {
    g.elapsed = g.safeUntil;
    g.thief = { x: g.guards[0].x, y: g.guards[0].y };
    g.checkCaught();
    assert.equal(g.lives, 3 - n);
  }
  assert.equal(g.phase, 'lost');
});

test('being caught puts the latest treasure back', () => {
  const g = new Game(seeded(4));
  g.safeUntil = 1e9;
  const real = g.cases.filter((c) => c.real);
  for (const c of real) { g.thief = { x: c.x, y: c.y }; g.act(['thief'], { type: 'grab' }); }
  assert.equal(g.loot, 3);
  g.safeUntil = 0;
  g.thief = { x: g.guards[0].x, y: g.guards[0].y };
  g.checkCaught();
  assert.equal(g.loot, 2);
  assert.equal(real[2].taken, false);
  assert.equal(g.phase, 'playing');
});

test('a guard on the radio sees nothing', () => {
  const g = new Game();
  g.act(['watcher'], { type: 'radio', guard: 0 });
  assert.deepEqual(g.guardSees(g.guards[0]), []);
});

test('lasers cost 10 seconds unless they are cut', () => {
  const g = noGuards(new Game());
  g.thief = { x: 8, y: 13 };
  g.act(['hacker'], { type: 'lasers' });
  move(g, 'left');
  assert.equal(g.penalty, 0);
  g.elapsed += RULES.laserCut;
  g.thief = { x: 8, y: 13 };
  move(g, 'left');
  assert.equal(g.penalty, RULES.laserHit);
});

test('the clock runs out', () => {
  const g = noGuards(new Game());
  for (let i = 0; i < 3600; i++) g.tick(50);
  assert.equal(g.phase, 'lost');
});

// A robot that knows everything and plans around where the guards will be.
// If it can win a layout, the layout is winnable.
function plan(g, ends) {
  const cache = new Map();
  const guardSteps = (t) => (t < g.nextGuardStep ? 0 : 1 + Math.floor((t - g.nextGuardStep) / RULES.guardStep));
  const danger = (n) => {
    if (!cache.has(n)) {
      cache.set(n, new Set(g.guards.flatMap((k) => {
        const { i } = k;
        k.i = (i + n) % k.path.length; g.placeGuard(k);
        const seen = g.guardSees(k).map(String);
        k.i = i; g.placeGuard(k);
        return seen;
      })));
    }
    return cache.get(n);
  };
  const safe = (p, t) => [50, 100, 150, 200].every((d) => !danger(guardSteps(t + d)).has(p));
  const start = { x: g.thief.x, y: g.thief.y, n: 0, dir: null, from: null };
  const queue = [start];
  const been = new Set();
  for (let q = 0; q < queue.length; q++) {
    const at = queue[q];
    if (ends.has(`${at.x},${at.y}`) && at.from) {
      const path = [];
      for (let k = at; k.from; k = k.from) path.unshift(k.dir);
      return path;
    }
    if (at.n > 300) continue;
    for (const [dir, [dx, dy]] of [...Object.entries(DIRS), [null, [0, 0]]]) {
      const x = at.x + dx, y = at.y + dy, n = at.n + 1, key = `${x},${y},${n}`;
      if (been.has(key) || '#l'.includes(MAP[y][x]) || !safe(`${x},${y}`, g.elapsed + at.n * 150)) continue;
      been.add(key);
      queue.push({ x, y, n, dir: dir === 'null' ? null : dir, from: at });
    }
  }
  return [];
}

function robot(g) {
  while (g.phase === 'playing') {
    const left = g.cases.filter((c) => c.real && !c.taken);
    const path = plan(g, new Set(left.length ? left.map((c) => `${c.x},${c.y}`) : ['11,15']));
    if (!path.length) { for (let i = 0; i < 3; i++) g.tick(50); continue; } // no unseen route right now: wait, or lose a life
    for (const dir of path) {
      if (dir) move(g, dir); else for (let i = 0; i < 3; i++) g.tick(50);
      const door = g.nearDoor();
      if (door) { g.act(['thief'], { type: 'code', code: door.code }); break; } // sight lines changed: plan again
      if (g.phase !== 'playing') return;
    }
    if (g.caseHere()?.real) g.act(['thief'], { type: 'grab' });
  }
}

test('every random layout can be won in time', () => {
  for (let s = 1; s <= 60; s++) {
    const g = new Game(seeded(s));
    robot(g);
    assert.equal(g.phase, 'won', `seed ${s}: ${g.reason} lives ${g.lives} loot ${g.loot}`);
  }
});
