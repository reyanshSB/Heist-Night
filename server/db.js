// Uses a normal PostgreSQL server when DATABASE_URL is set,
// otherwise PGlite: real Postgres running inside Node, saved in ./data.
import { mkdirSync } from 'node:fs';

export async function openDb({ url = process.env.DATABASE_URL, dir = './data/pg' } = {}) {
  let db;
  if (url) {
    const { default: pg } = await import('pg');
    db = new pg.Pool({ connectionString: url });
    // Hosted databases close idle connections. Without this, that would crash the server.
    db.on('error', (e) => console.error('Database connection dropped:', e.message));
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    if (dir) mkdirSync(dir, { recursive: true });
    db = await PGlite.create(dir || undefined);
  }
  await db.query(`CREATE TABLE IF NOT EXISTS runs (
    id SERIAL PRIMARY KEY,
    team TEXT NOT NULL,
    won BOOLEAN NOT NULL,
    score INTEGER NOT NULL,
    time_left_ms INTEGER NOT NULL,
    loot INTEGER NOT NULL,
    replay JSONB NOT NULL,
    played_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await db.query(`CREATE TABLE IF NOT EXISTS run_players (
    run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    PRIMARY KEY (run_id, role))`);
  await db.query('CREATE INDEX IF NOT EXISTS runs_score ON runs (score DESC)');

  const crew = `(SELECT json_agg(json_build_object('name', p.name, 'role', p.role) ORDER BY p.role)
    FROM run_players p WHERE p.run_id = r.id) AS crew`;
  return {
    // A single statement, so a run is never saved without its crew.
    async saveRun({ team, won, score, timeLeft, loot, replay, crew: people }) {
      const { rows } = await db.query(
        `WITH r AS (INSERT INTO runs (team, won, score, time_left_ms, loot, replay)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb) RETURNING id),
         p AS (INSERT INTO run_players (run_id, name, role)
           SELECT r.id, x.name, x.role FROM r, jsonb_to_recordset($7::jsonb) AS x(name text, role text))
         SELECT id FROM r`,
        [team, won, score, timeLeft, loot, JSON.stringify(replay), JSON.stringify(people)]);
      return rows[0].id;
    },
    async topRuns() {
      const { rows } = await db.query(
        `SELECT r.id, r.team, r.score, r.time_left_ms, ${crew} FROM runs r
         WHERE r.won ORDER BY r.score DESC, r.id LIMIT 10`);
      return rows;
    },
    async getRun(id) {
      const { rows } = await db.query(
        `SELECT r.id, r.team, r.won, r.score, r.time_left_ms, r.loot, r.replay, ${crew} FROM runs r WHERE r.id = $1`, [id]);
      return rows[0] ?? null;
    },
    close: () => (db.end ? db.end() : db.close()),
  };
}
