import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { io as connect } from 'socket.io-client';
import { openDb } from '../server/db.js';
import { createApp } from '../server/app.js';

let app, db, url;
const open = [];
const client = () => { const s = connect(url, { forceNew: true, reconnection: false }); open.push(s); s.on('view', (v) => { s.view = v; }); s.on('room', (r) => { s.room = r; }); return s; };
const ask = (s, name, data = {}) => s.timeout(3000).emitWithAck(name, data);
const until = async (fn, ms = 3000) => { const end = Date.now() + ms; while (!fn()) { if (Date.now() > end) throw new Error(`timed out: ${fn}`); await new Promise((r) => setTimeout(r, 20)); } };

before(async () => {
  db = await openDb({ url: '', dir: '' });
  app = createApp(db, { graceMs: 400, emptyMs: 400 });
  await new Promise((r) => app.http.listen(0, r));
  url = `http://localhost:${app.http.address().port}`;
});
after(async () => { open.forEach((s) => s.disconnect()); app.rooms.stop(); await app.io.close(); await db.close(); });

async function crew() {
  const roles = ['thief', 'navigator', 'watcher', 'hacker'];
  const s = roles.map(client);
  const made = await ask(s[0], 'create', { team: 'Testers', name: 'P0' });
  const seats = [made];
  for (let i = 1; i < 4; i++) seats.push(await ask(s[i], 'join', { code: made.code, name: `P${i}` }));
  for (let i = 0; i < 4; i++) assert.ok((await ask(s[i], 'role', { role: roles[i] })).ok);
  return { s, seats, code: made.code, room: app.rooms.rooms.get(made.code) };
}

test('four players each receive only their own view, then a win is saved with its replay', async () => {
  const { s, room } = await crew();
  assert.equal((await ask(s[1], 'role', { role: 'thief' })).ok, false);
  assert.ok((await ask(s[2], 'start')).ok);
  await until(() => s.every((c) => c.view));
  assert.deepEqual(s.map((c) => Object.keys(c.view.roles)), [['thief'], ['navigator'], ['watcher'], ['hacker']]);

  room.game.guards = [];
  room.game.cases.forEach((c) => { if (c.real) c.taken = true; });
  room.game.thief = { x: 11, y: 14 };
  await ask(s[0], 'act', { type: 'hold', dir: 'down' });
  await until(() => s[3].room.runId);
  const top = await (await fetch(`${url}/api/runs`)).json();
  assert.equal(top[0].team, 'Testers');
  assert.equal(top[0].crew.length, 4);
  const run = await (await fetch(`${url}/api/runs/${top[0].id}`)).json();
  assert.ok(run.replay.frames.length > 1);
  assert.equal((await fetch(`${url}/api/runs/abc`)).status, 404);
  await ask(s[0], 'again');
  await until(() => !s[1].room.playing);
});

test('the heist pauses for a dropped player, who can come back to the same seat', async () => {
  const { s, seats, code, room } = await crew();
  await ask(s[0], 'start');
  s[3].disconnect();
  await until(() => s[0].view?.waitingFor.length === 1);
  const at = room.game.elapsed;
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(room.game.elapsed, at);
  const back = client();
  assert.ok((await ask(back, 'join', { code, token: seats[3].token, resume: true })).ok);
  await until(() => back.view?.roles.hacker && room.game.elapsed > at);
});

test('if they do not come back, someone else takes the role', async () => {
  const { s, room } = await crew();
  await ask(s[0], 'start');
  s[3].disconnect();
  await until(() => room.members.length === 3);
  assert.ok(room.members.some((m) => m.roles.includes('hacker')));
});

test('bad input is refused without crashing', async () => {
  const s = client();
  assert.equal((await ask(s, 'join', { code: 'ZZZZZ' })).ok, false);
  assert.equal((await ask(s, 'start')).ok, false);
  s.emit('act', 'junk'); s.emit('role');
  const r = await ask(s, 'create', { name: { a: 1 }, team: 5 });
  assert.ok(r.ok);
  assert.equal((await ask(s, 'start')).ok, false);
});
