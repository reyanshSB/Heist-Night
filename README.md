# Heist Night

A museum heist for four phones. Nobody sees the whole picture, so you have to talk.

| Role | Sees | Can do |
| --- | --- | --- |
| Thief | Two steps around them | Move, type door codes, open cases |
| Navigator | Walls, doors, case names | Give directions |
| Watcher | Guards and where they look | Distract one guard for 4 seconds |
| Hacker | Door codes, which treasures are real | Cut the lasers for 5 seconds |

Steal the three real treasures and return to the entrance within three minutes. Guards take a life and
put your latest treasure back. Fakes, wrong codes and lasers cost time.

## Run it

    npm install
    npm start

Open http://localhost:4000 and choose **Use as big screen**. Players scan the QR code; phones must be on
the same Wi-Fi. To try it alone, choose **Create and play** and take all four jobs.

- `npm run dev`: live reload while editing (open http://localhost:5173)
- `npm test`: rules, networking and database tests

## Settings (optional)

- `PORT`: default 4000
- `DATABASE_URL`: use a PostgreSQL server. Without it, data is kept in `./data` by PGlite, an embedded Postgres.
- `PUBLIC_URL`: the address to put in the QR code once the game is hosted online

## Where things are

- `server/level.js`: the map, guard routes and treasure names. Edit the text map to change the museum.
- `server/game.js`: every rule, with timings in `RULES` at the top
- `server/rooms.js`: rooms, roles, pausing and reconnecting. Each player is sent only their own role's view.
- `server/db.js`: saved runs, crews and replays
- `client/src/`: the React screens

Rooms live in memory, so run a single server process. Restarting it ends any game in progress.

## Put it online

1. Create a PostgreSQL database at neon.tech and copy its connection string.
2. On render.com choose New, then Blueprint, and pick this repository.
3. Paste the connection string when Render asks for `DATABASE_URL`.
