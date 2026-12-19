import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import * as schema from './schema.js';
import { MIGRATIONS_DIR } from '../paths.js';

export type AppDatabase = BetterSQLite3Database<typeof schema> & { $client: Database.Database };

/**
 * Ouvre (ou crée) la base SQLite et applique les migrations.
 * `:memory:` est accepté pour les tests.
 */
export function openDatabase(file: string, options: { reset?: boolean } = {}): AppDatabase {
  if (file !== ':memory:') {
    mkdirSync(path.dirname(file), { recursive: true });
    if (options.reset) {
      for (const suffix of ['', '-wal', '-shm']) rmSync(file + suffix, { force: true });
    }
  }
  const sqlite = new Database(file);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  const db = drizzle(sqlite, { schema }) as AppDatabase;
  migrate(db, { migrationsFolder: MIGRATIONS_DIR });
  return db;
}
