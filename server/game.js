// All the rules live here. No network or database code, so it is easy to test.
import { MAP, GUARD_ROUTES, TREASURES } from './level.js';

export const ROLES = ['thief', 'navigator', 'watcher', 'hacker'];
export const RULES = {
  time: 180_000, lives: 3, lootNeeded: 3, sight: 2,
  thiefStep: 150, guardStep: 420, guardSight: 3,
  codeLife: 30_000, wrongCode: 5_000, fakeCase: 15_000, laserHit: 10_000,
  radioTime: 4_000, radioCooldown: 15_000,
  laserCut: 5_000, laserCooldown: 18_000,
  safeAfterCaught: 2_000, frameEvery: 200,
};
export const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

const cells = [];
MAP.forEach((row, y) => [...row].forEach((c, x) => cells.push({ x, y, c })));
const START = cells.find((t) => t.c === 'X');
const DOORS = cells.filter((t) => /[A-E]/.test(t.c)).map((t) => ({ id: t.c, x: t.x, y: t.y }));
const CASES = cells.filter((t) => /[1-6]/.test(t.c)).sort((a, b) => a.c - b.c);
const at = (x, y) => MAP[y]?.[x] ?? '#';

function expandRoute(corners) {
  const path = [];
  corners.forEach(([x, y], i) => {
    const [nx, ny] = corners[(i + 1) % corners.length];
    while (x !== nx || y !== ny) {
      path.push([x, y]);
      x += Math.sign(nx - x);
      y += Math.sign(ny - y);
    }
  });
  return path;
}

function shuffle(list, rng) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export class Game {
  constructor(rng = Math.random) {
    this.rng = rng;
    this.elapsed = 0;
    this.penalty = 0;
    this.lives = RULES.lives;
    this.phase = 'playing'; // playing | won | lost
    this.reason = null;
    this.thief = { x: START.x, y: START.y };
    this.held = null;
    this.pending = null;
    this.nextMove = 0;
    this.safeUntil = RULES.safeAfterCaught;
    this.doors = DOORS.map((d) => ({ ...d, open: false }));
    const names = shuffle(TREASURES, rng);
    this.cases = CASES.map((c, i) => ({ n: Number(c.c), x: c.x, y: c.y, name: names[i], real: false, taken: false }));
    shuffle(this.cases, rng).slice(0, RULES.lootNeeded).forEach((c) => { c.real = true; });
    this.guards = GUARD_ROUTES.map((r) => {
      const path = expandRoute(r);
      const g = { path, i: 0, radioUntil: 0 };
      this.placeGuard(g);
      return g;
    });
    this.nextGuardStep = RULES.guardStep;
    this.radioReady = 0;
    this.laserOffUntil = 0;
    this.laserReady = 0;
    this.bag = []; // real treasures, in the order they were taken
    this.events = [];
    this.frames = [];
    this.nextFrame = 0;
    this.newCodes();
    this.log('The crew is in. Three minutes on the clock.', 'info');
    this.record();
  }

  get timeLeft() { return Math.max(0, RULES.time - this.elapsed - this.penalty); }
  get loot() { return this.cases.filter((c) => c.taken && c.real).length; }
  get lasersOn() { return this.elapsed >= this.laserOffUntil; }
  get score() {
    return this.phase === 'won'
      ? 1000 + Math.floor(this.timeLeft / 1000) * 10 + this.lives * 200
      : this.loot * 100;
  }

  log(text, kind) { this.events.push({ t: this.elapsed, text, kind }); }

  newCodes() {
    const used = new Set();
    for (const d of this.doors) {
      do { d.code = String(Math.floor(this.rng() * 1000)).padStart(3, '0'); } while (used.has(d.code));
      used.add(d.code);
    }
    this.codesUntil = this.elapsed + RULES.codeLife;
  }

  placeGuard(g) {
    const [x, y] = g.path[g.i];
    const [nx, ny] = g.path[(g.i + 1) % g.path.length];
    Object.assign(g, { x, y, dx: nx - x, dy: ny - y });
  }

  opaque(x, y) {
    const c = at(x, y);
    return c === '#' || (/[A-E]/.test(c) && !this.doors.find((d) => d.id === c).open);
  }

  clearLine(x0, y0, x1, y1) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let i = 1; i <= n; i++) {
      if (this.opaque(Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n))) return false;
    }
    return true;
  }

  onRadio(g) { return this.elapsed < g.radioUntil; }

  guardSees(g) {
    if (this.onRadio(g)) return [];
    const seen = [[g.x, g.y]];
    for (let d = 1; d <= RULES.guardSight; d++) {
      const w = Math.floor(d / 2);
      for (let s = -w; s <= w; s++) {
        const x = g.x + g.dx * d - g.dy * s;
        const y = g.y + g.dy * d + g.dx * s;
        if (this.clearLine(g.x, g.y, x, y)) seen.push([x, y]);
      }
    }
    return seen;
  }

  tick(ms) {
    if (this.phase !== 'playing') return;
    this.elapsed += ms;
    if (this.timeLeft <= 0) return this.finish('lost', 'The clock ran out.');
    if (this.elapsed >= this.codesUntil) this.newCodes();
    if (this.elapsed >= this.nextGuardStep) {
      this.nextGuardStep += RULES.guardStep;
      for (const g of this.guards) {
        if (this.onRadio(g)) continue;
        g.i = (g.i + 1) % g.path.length;
        this.placeGuard(g);
      }
    }
    // Checked before and after the thief moves, so nobody can swap places with a guard unseen.
    this.checkCaught();
    const dir = this.pending ?? this.held;
    if (this.phase === 'playing' && dir && this.elapsed >= this.nextMove) {
      this.pending = null;
      this.nextMove = this.elapsed + RULES.thiefStep;
      this.step(dir);
      this.checkCaught();
    }
    if (this.elapsed >= this.nextFrame) this.record();
  }

  step(dir) {
    const [dx, dy] = DIRS[dir];
    const x = this.thief.x + dx;
    const y = this.thief.y + dy;
    if (this.opaque(x, y)) return;
    this.thief = { x, y };
    if (at(x, y) === 'l' && this.lasersOn) this.punish(RULES.laserHit, 'Laser tripped! 10 seconds lost.');
    if (at(x, y) === 'X' && this.loot >= RULES.lootNeeded) this.finish('won', 'Out the door with all three.');
  }

  punish(ms, text) {
    this.penalty += ms;
    this.log(text, 'bad');
    if (this.timeLeft <= 0) this.finish('lost', 'The clock ran out.');
  }

  checkCaught() {
    if (this.phase !== 'playing' || this.elapsed < this.safeUntil) return;
    const { x, y } = this.thief;
    if (!this.guards.some((g) => this.guardSees(g).some(([gx, gy]) => gx === x && gy === y))) return;
    this.lives -= 1;
    this.held = this.pending = null;
    this.record();
    if (this.lives <= 0) {
      this.log('Caught for the last time.', 'bad');
      this.finish('lost', 'The guards got the thief.');
      return;
    }
    // The entrance is also the exit, so being caught must cost loot or it would be a free ride home.
    const lost = this.bag.pop();
    if (lost) lost.taken = false;
    this.log(`Spotted! ${lost ? `The ${lost.name} is back in its case.` : 'Back to the entrance.'} ${this.lives} ${this.lives === 1 ? 'life' : 'lives'} left.`, 'bad');
    this.thief = { x: START.x, y: START.y };
    this.safeUntil = this.elapsed + RULES.safeAfterCaught;
  }

  nearDoor() {
    const { x, y } = this.thief;
    return this.doors.find((d) => !d.open && Math.abs(d.x - x) + Math.abs(d.y - y) === 1);
  }

  caseHere() { return this.cases.find((c) => !c.taken && c.x === this.thief.x && c.y === this.thief.y); }

  // One entry point for every player action. A player may only use the tools of a role they hold.
  act(roles, a) {
    if (this.phase !== 'playing' || !a || typeof a !== 'object') return;
    const can = (r) => roles.includes(r);
    if (a.type === 'hold' && can('thief')) {
      const dir = Object.hasOwn(DIRS, String(a.dir)) ? a.dir : null;
      this.held = dir;
      if (dir) this.pending = dir;
    } else if (a.type === 'code' && can('thief')) {
      const door = this.nearDoor();
      if (!door || !/^\d{3}$/.test(String(a.code))) return;
      if (String(a.code) === door.code) {
        door.open = true;
        this.log(`Door ${door.id} is open.`, 'good');
      } else this.punish(RULES.wrongCode, `Wrong code on door ${door.id}. 5 seconds lost.`);
    } else if (a.type === 'grab' && can('thief')) {
      const c = this.caseHere();
      if (!c) return;
      c.taken = true;
      if (!c.real) return this.punish(RULES.fakeCase, `The ${c.name} was a fake! 15 seconds lost.`);
      this.bag.push(c);
      this.log(`Got the ${c.name}.${this.loot >= RULES.lootNeeded ? ' Now get out!' : ''}`, 'good');
    } else if (a.type === 'radio' && can('watcher')) {
      const g = Number.isInteger(a.guard) ? this.guards[a.guard] : null;
      if (!g || this.elapsed < this.radioReady) return;
      g.radioUntil = this.elapsed + RULES.radioTime;
      this.radioReady = this.elapsed + RULES.radioCooldown;
      this.log('A guard is busy on the radio.', 'info');
    } else if (a.type === 'lasers' && can('hacker')) {
      if (this.elapsed < this.laserReady) return;
      this.laserOffUntil = this.elapsed + RULES.laserCut;
      this.laserReady = this.elapsed + RULES.laserCooldown;
      this.log('Lasers are down for 5 seconds.', 'info');
    }
  }

  finish(phase, reason) {
    if (this.phase !== 'playing') return;
    this.phase = phase;
    this.reason = reason;
    this.held = this.pending = null;
    this.log(reason, phase === 'won' ? 'good' : 'bad');
    this.record();
  }

  record() {
    this.nextFrame = this.elapsed + RULES.frameEvery;
    this.frames.push({
      t: this.elapsed,
      p: [this.thief.x, this.thief.y],
      g: this.guards.map((g) => [g.x, g.y, g.dx, g.dy]),
      d: this.doors.filter((d) => d.open).map((d) => d.id).join(''),
      c: this.cases.filter((c) => c.taken).map((c) => c.n).join(''),
      l: this.lasersOn ? 1 : 0,
    });
  }

  replay() {
    return {
      map: MAP, frames: this.frames, events: this.events,
      cases: this.cases.map(({ n, x, y, name, real }) => ({ n, x, y, name, real })),
    };
  }

  // What everyone may know. Nothing secret goes in here.
  publicView() {
    return {
      phase: this.phase, reason: this.reason, timeLeft: this.timeLeft, lives: this.lives,
      loot: this.loot, lootNeeded: RULES.lootNeeded, events: this.events.slice(-3),
    };
  }

  // Only the information this one role is allowed to have.
  roleView(role) {
    const { x, y } = this.thief;
    if (role === 'thief') {
      const r = RULES.sight;
      const near = (o) => Math.abs(o.x - x) <= r && Math.abs(o.y - y) <= r;
      const door = this.nearDoor();
      return {
        x, y,
        tiles: cells.filter(near).map((t) => ({
          x: t.x, y: t.y,
          c: /[1-6]/.test(t.c) ? (this.cases.find((k) => k.n === Number(t.c)).taken ? '.' : '?')
            : /[A-E]/.test(t.c) && this.doors.find((d) => d.id === t.c).open ? '/' : t.c,
        })),
        guards: this.guards.filter(near).map((g) => ({ x: g.x, y: g.y, dx: g.dx, dy: g.dy, radio: this.onRadio(g) })),
        lasersOn: this.lasersOn, door: door?.id ?? null, caseHere: !!this.caseHere(),
        safe: this.elapsed < this.safeUntil,
      };
    }
    if (role === 'navigator') {
      return {
        map: MAP, thief: { x, y }, open: this.doors.filter((d) => d.open).map((d) => d.id),
        cases: this.cases.map(({ n, x: cx, y: cy, name, taken }) => ({ n, x: cx, y: cy, name, taken })),
      };
    }
    if (role === 'watcher') {
      return {
        w: MAP[0].length, h: MAP.length, thief: { x, y },
        guards: this.guards.map((g) => ({ x: g.x, y: g.y, dx: g.dx, dy: g.dy, radio: this.onRadio(g), sees: this.guardSees(g) })),
        radioIn: Math.max(0, this.radioReady - this.elapsed),
      };
    }
    return {
      codes: this.doors.map(({ id, code, open }) => ({ id, code, open })),
      codesIn: this.codesUntil - this.elapsed,
      targets: this.cases.filter((c) => c.real).map(({ name, taken }) => ({ name, taken })).sort((a, b) => a.name.localeCompare(b.name)),
      lasersOff: Math.max(0, this.laserOffUntil - this.elapsed),
      lasersIn: Math.max(0, this.laserReady - this.elapsed),
    };
  }
}
