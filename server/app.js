import express from 'express';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { Rooms } from './rooms.js';

export function lanAddress() {
  const all = Object.entries(networkInterfaces()).flatMap(([name, list]) =>
    list.filter((a) => a.family === 'IPv4' && !a.internal).map((a) => ({ name, address: a.address })));
  return (all.find((a) => a.name === 'en0') ?? all.find((a) => /^(en|eth|wl)/.test(a.name)) ?? all[0])?.address ?? 'localhost';
}

export function createApp(db, options) {
  const app = express();
  const http = createServer(app);
  const io = new Server(http, { maxHttpBufferSize: 10_000 });
  const rooms = new Rooms(io, db, options);

  app.disable('x-powered-by');
  app.get('/api/info', (_req, res) => res.json({ lan: lanAddress(), publicUrl: process.env.PUBLIC_URL ?? null }));
  app.get('/api/runs', async (_req, res) => res.json(await db.topRuns()));
  app.get('/api/runs/:id', async (req, res) => {
    const id = /^\d{1,9}$/.test(req.params.id) ? Number(req.params.id) : 0;
    const run = await db.getRun(id);
    if (run) res.json(run); else res.status(404).json({ error: 'No such run' });
  });
  app.use(express.static(fileURLToPath(new URL('../client/dist', import.meta.url))));
  return { http, io, rooms };
}
