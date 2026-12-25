import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, rmSync } from 'node:fs';
import path from 'node:path';
import * as schema from './schema.js';
import { MIGRATIONS_DIR } from '../paths.js';

export type AppDatabase = BetterSQLite3Database<typeof schema> & { $client: Database.Database };

/**
 * Réserve la base à l'utilisateur courant : elle contient les historiques non masqués.
 * Le fichier est créé avant SQLite pour n'être jamais lisible par d'autres, même brièvement ;
 * SQLite donne ensuite les mêmes droits aux fichiers `-wal` et `-shm`. Sans effet sous Windows.
 */
function restrictAccess(file: string) {
  if (!existsSync(file)) closeSync(openSync(file, 'a', 0o600));
  for (const suffix of ['', '-wal', '-shm']) {
    if (!existsSync(file + suffix)) continue;
    try {
      chmodSync(file + suffix, 0o600);
    } catch {
      console.warn(`Impossible de restreindre les droits de ${file + suffix} : d'autres comptes peuvent peut-être le lire.`);
    }
  }
}

/**
 * Ouvre (ou crée) la base SQLite et applique les migrations.
 * `:memory:` est accepté pour les tests.
 */
export function openDatabase(file: string, options: { reset?: boolean } = {}): AppDatabase {
  if (file !== ':memory:') {
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    if (options.reset) {
      for (const suffix of ['', '-wal', '-shm']) rmSync(file + suffix, { force: true });
    }
    restrictAccess(file);
  }
  const sqlite = new Database(file);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  const db = drizzle(sqlite, { schema }) as AppDatabase;
  migrate(db, { migrationsFolder: MIGRATIONS_DIR });
  return db;
}
