import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';

export const socket = io();
// Kept per tab, so a refresh returns you to your seat and two tabs can be two players.
const KEY = 'heist-seat';
const seat = () => { try { return JSON.parse(sessionStorage.getItem(KEY)); } catch { return null; } };

export async function ask(name, data = {}) {
  let r;
  try { r = await socket.timeout(5000).emitWithAck(name, data); }
  catch { r = { ok: false, error: 'The server is not answering. Check your connection.' }; }
  if (r.ok && r.token) sessionStorage.setItem(KEY, JSON.stringify({ code: r.code, token: r.token }));
  return r;
}
export const act = (type, extra) => socket.emit('act', { type, ...extra });

export function useRoom() {
  const [room, setRoom] = useState(null);
  const [view, setView] = useState(null);
  const [online, setOnline] = useState(socket.connected);
  const [ready, setReady] = useState(!seat());
  useEffect(() => {
    const up = async () => {
      setOnline(true);
      const s = seat();
      if (s) {
        const r = await ask('join', { ...s, resume: true });
        if (!r.ok) { sessionStorage.removeItem(KEY); setRoom(null); setView(null); }
      }
      setReady(true);
    };
    const down = () => setOnline(false);
    const onRoom = (r) => { setRoom(r); if (!r.playing) setView(null); };
    socket.on('connect', up);
    socket.on('disconnect', down);
    socket.on('room', onRoom);
    socket.on('view', setView);
    if (socket.connected) up();
    return () => { socket.off('connect', up); socket.off('disconnect', down); socket.off('room', onRoom); socket.off('view', setView); };
  }, []);
  const leave = () => { socket.emit('leave'); sessionStorage.removeItem(KEY); setRoom(null); setView(null); };
  return { room, view, online, ready, leave };
}
