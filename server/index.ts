import { openDatabase } from './db/client.js';
import { Store } from './services/store.js';
import { createApp } from './app.js';
import { DEFAULT_WATCH_INTERVAL_MS, FolderWatcher } from './services/watcher.js';
import { CLIENT_DIST_DIR, DEFAULT_DB_PATH } from './paths.js';

const port = Number(process.env.AGENTTRAIL_PORT ?? 4317);
const host = '127.0.0.1';
const dbPath = process.env.AGENTTRAIL_DB ?? DEFAULT_DB_PATH;

const db = openDatabase(dbPath, { reset: process.env.AGENTTRAIL_RESET_DB === '1' });
const store = new Store(db);
const watchInterval = Number(process.env.AGENTTRAIL_WATCH_INTERVAL_MS ?? DEFAULT_WATCH_INTERVAL_MS);
const watcher = new FolderWatcher(store, Number.isFinite(watchInterval) && watchInterval >= 200 ? watchInterval : DEFAULT_WATCH_INTERVAL_MS);
const app = createApp(store, { clientDir: CLIENT_DIST_DIR, watcher });

const server = app.listen(port, host, () => {
  watcher.start();
  console.log(`\n  AgentTrail est prêt : http://localhost:${port}`);
  console.log(`  Base de données : ${dbPath}`);
  console.log('  Traitement 100 % local, aucune télémétrie.\n');
});

server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Le port ${port} est déjà utilisé. Définissez AGENTTRAIL_PORT pour en choisir un autre.`);
  } else {
    console.error(err);
  }
  process.exit(1);
});

const shutdown = () => {
  watcher.stop();
  server.close(() => {
    db.$client.close();
    process.exit(0);
  });
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
