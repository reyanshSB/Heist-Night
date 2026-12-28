import { randomBytes, randomInt } from 'node:crypto';
import { Game, ROLES } from './game.js';

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const TICK = 50;
const clean = (s, max, fallback) => (typeof s === 'string' ? s.trim().replace(/\s+/g, ' ').slice(0, max) : '') || fallback;

export class Rooms {
  constructor(io, db, { graceMs = 30_000, emptyMs = 120_000 } = {}) {
    Object.assign(this, { io, db, graceMs, emptyMs, rooms: new Map() });
    this.last = Date.now();
    this.timer = setInterval(() => this.tick(), TICK);
    io.on('connection', (s) => this.connect(s));
  }

  stop() { clearInterval(this.timer); }

  connect(socket) {
    // Every handler checks its input: clients can send anything.
    const on = (name, fn) => socket.on(name, (data, reply) => {
      const answer = typeof reply === 'function' ? reply : () => {};
      try { answer({ ok: true, ...fn(data && typeof data === 'object' ? data : {}) }); }
      catch (e) { answer({ ok: false, error: e.friendly ? e.message : 'Something went wrong.' }); if (!e.friendly) console.error(e); }
    });
    const fail = (m) => { throw Object.assign(new Error(m), { friendly: true }); };
    const mine = () => {
      const { room, member } = socket.data;
      if (!room || !member || member.socket !== socket) fail('You are not in a room.');
      return socket.data;
    };

    on('create', (d) => {
      if (this.rooms.size >= 500) fail('Too many rooms are open. Try again soon.');
      this.leave(socket);
      let code;
      do { code = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); } while (this.rooms.has(code));
      const room = { code, team: clean(d.team, 24, 'The Night Shift'), members: [], game: null, runId: null, saving: false, emptySince: null };
      this.rooms.set(code, room);
      return this.enter(socket, room, d);
    });
    on('join', (d) => {
      const room = this.rooms.get(String(d.code ?? '').trim().toUpperCase());
      if (!room) fail('No room has that code.');
      const known = typeof d.token === 'string' && room.members.find((m) => m.token === d.token);
      if (!known && d.resume) fail('That seat has expired.');
      if (!known && room.members.length >= 12) fail('That room is full.');
      if (socket.data.member !== known) this.leave(socket);
      return this.enter(socket, room, d, known);
    });
    on('role', (d) => {
      const { room, member } = mine();
      if (room.game) fail('The heist has already started.');
      if (member.screen) fail('The big screen cannot take a role.');
      if (!ROLES.includes(d.role)) fail('Unknown role.');
      const holder = room.members.find((m) => m.roles.includes(d.role));
      if (holder && holder !== member) fail(`${holder.name} already has that role.`);
      member.roles = holder ? member.roles.filter((r) => r !== d.role) : [...member.roles, d.role];
      this.sendRoom(room);
    });
    on('start', () => {
      const { room } = mine();
      if (room.game) return;
      if (!ROLES.every((r) => room.members.some((m) => m.roles.includes(r)))) fail('Every role needs a player.');
      room.game = new Game();
      room.runId = null;
      this.sendRoom(room);
      this.sendViews(room);
    });
    on('act', (d) => {
      const { room, member } = mine();
      if (room.game && !this.missing(room).length) room.game.act(member.roles, d);
    });
    on('again', () => {
      const { room } = mine();
      if (!room.game || room.game.phase === 'playing' || room.saving) return;
      room.game = null;
      this.sendRoom(room);
    });
    on('leave', () => this.leave(socket));
    socket.on('disconnect', () => {
      const { room, member } = socket.data;
      if (!member || member.socket !== socket) return;
      member.socket = null;
      member.goneAt = Date.now();
      if (room.game) room.game.held = room.game.pending = null;
      this.sendRoom(room);
    });
  }

  enter(socket, room, d, known) {
    const member = known || { token: randomBytes(18).toString('base64url'), name: clean(d.name, 16, d.screen ? 'Big screen' : 'Player'), screen: !!d.screen, roles: [] };
    if (!known) room.members.push(member);
    if (member.socket && member.socket !== socket) member.socket.disconnect(true);
    member.socket = socket;
    member.goneAt = null;
    socket.data = { room, member };
    this.sendRoom(room);
    if (room.game) this.sendViews(room);
    return { code: room.code, token: member.token };
  }

  leave(socket) {
    const { room, member } = socket.data;
    if (!room || !member) return;
    socket.data = {};
    this.remove(room, member);
  }

  remove(room, member) {
    room.members = room.members.filter((m) => m !== member);
    // Mid-heist, hand their job to whoever has the fewest so the game can continue.
    if (room.game?.phase === 'playing') {
      const next = room.members.filter((m) => m.socket && !m.screen).sort((a, b) => a.roles.length - b.roles.length)[0];
      if (next) next.roles = [...next.roles, ...member.roles];
      else if (member.roles.length) room.game = null;
    }
    this.sendRoom(room);
  }

  missing(room) { return room.members.filter((m) => m.roles.length && !m.socket); }

  tick() {
    const now = Date.now();
    const steps = Math.min(5, Math.floor((now - this.last) / TICK));
    if (!steps) return;
    this.last = now - ((now - this.last) % TICK);
    this.count = (this.count ?? 0) + 1;
    for (const room of this.rooms.values()) {
      for (const m of room.members) if (!m.socket && now - m.goneAt > this.graceMs) this.remove(room, m);
      if (room.members.some((m) => m.socket)) room.emptySince = null;
      else if (!room.emptySince) room.emptySince = now;
      else if (now - room.emptySince > this.emptyMs) { this.rooms.delete(room.code); continue; }

      const { game } = room;
      if (game?.phase !== 'playing') continue;
      if (!this.missing(room).length) for (let i = 0; i < steps; i++) game.tick(TICK);
      if (game.phase !== 'playing') this.finish(room);
      else if (this.count % 2 === 0) this.sendViews(room);
    }
  }

  async finish(room) {
    const { game } = room;
    room.saving = true;
    this.sendViews(room);
    try {
      room.runId = await this.db.saveRun({
        team: room.team, won: game.phase === 'won', score: game.score, timeLeft: game.timeLeft, loot: game.loot, replay: game.replay(),
        crew: room.members.flatMap((m) => m.roles.map((role) => ({ name: m.name, role }))),
      });
    } catch (e) { console.error('Could not save the run:', e); }
    room.saving = false;
    this.sendRoom(room);
  }

  sendRoom(room) {
    for (const m of room.members) {
      m.socket?.emit('room', {
        code: room.code, team: room.team, playing: !!room.game, runId: room.runId, saving: room.saving,
        score: room.game?.score ?? 0,
        you: { name: m.name, screen: m.screen, roles: m.roles },
        members: room.members.map((o) => ({ name: o.name, screen: o.screen, roles: o.roles, online: !!o.socket })),
      });
    }
  }

  sendViews(room) {
    const common = { ...room.game.publicView(), waitingFor: this.missing(room).map((m) => m.name) };
    for (const m of room.members) {
      m.socket?.emit('view', { ...common, roles: Object.fromEntries(m.roles.map((r) => [r, room.game.roleView(r)])) });
    }
  }
}
