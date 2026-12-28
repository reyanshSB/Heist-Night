import { openDb } from './db.js';
import { createApp, lanAddress } from './app.js';

const port = Number(process.env.PORT) || 4000;
const db = await openDb();
const { http, io, rooms } = createApp(db);
http.listen(port, () => {
  console.log(`\nHeist Night is running\n  This computer:  http://localhost:${port}\n  Phones (same Wi-Fi):  http://${lanAddress()}:${port}\n`);
});
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => { rooms.stop(); await io.close(); await db.close(); process.exit(0); });
}
