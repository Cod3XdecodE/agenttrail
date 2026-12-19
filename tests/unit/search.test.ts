import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../../server/db/client';
import * as schema from '../../server/db/schema';
import { MIGRATIONS_DIR } from '../../server/paths';
import { ftsPhrase, Store } from '../../server/services/store';

const sample = readFileSync(new URL('../fixtures/claude-code-sample.jsonl', import.meta.url), 'utf8');
const codex = readFileSync(new URL('../fixtures/codex-sample.jsonl', import.meta.url), 'utf8');

/** Vérification d'intégrité FTS5 : lève une erreur si un index diverge de sa table. */
function checkIntegrity(raw: Database.Database) {
  for (const t of ['events_fts', 'commands_fts', 'files_fts']) raw.exec(`insert into ${t}(${t}, rank) values ('integrity-check', 1)`);
}

let store: Store;
let raw: Database.Database;
beforeEach(() => {
  const db = openDatabase(':memory:');
  raw = db.$client;
  store = new Store(db);
  store.importText({ fileName: 'a.jsonl', text: sample, source: 'upload' });
  store.importText({ fileName: 'b.jsonl', text: codex, source: 'upload' });
});

describe('recherche plein texte FTS5', () => {
  it('protège le texte saisi : jamais interprété comme opérateur FTS5', () => {
    expect(ftsPhrase('ab')).toBeNull();
    expect(ftsPhrase('tri')).toBe('"tri"');
    expect(ftsPhrase('a "b" c', 'summary')).toBe('summary : "a ""b"" c"');
    for (const q of ['"', 'tri" OR "x', 'NOT tri', 'tri*', '(src', 'summary : x', 'a AND b', "l'agent", '%_\\']) {
      expect(() => store.search(q)).not.toThrow();
      expect(() => store.listCommands({ q })).not.toThrow();
      expect(() => store.listFiles({ q })).not.toThrow();
    }
  });

  it('trouve des fragments, sans tenir compte de la casse ni des accents', () => {
    // « Écriture de /home/dev/projet/src/tri.ts » : accent, majuscule et fragment de chemin.
    expect(store.search('ecriture').events.some((e) => e.summary.startsWith('Écriture'))).toBe(true);
    expect(store.search('ÉCRITURE').events.length).toBe(store.search('ecriture').events.length);
    expect(store.search('ri.t').files.map((f) => f.path)).toContain('/home/dev/projet/src/tri.ts');
    expect(store.listFiles({ q: 'src/tri' }).map((f) => f.path)).toEqual(expect.arrayContaining(['/home/dev/projet/src/tri.ts', '/home/dev/projet/src/tri.js']));
    expect(store.listCommands({ q: 'npm te' }).items.map((c) => c.command)).toEqual(['npm test', 'npm test']);
    // Le texte complet d'un message est indexé, pas seulement son résumé.
    expect(store.search('Fictif-2026').messages).toHaveLength(1);
  });

  it('donne les mêmes résultats que l’ancienne recherche (LIKE) sur du texte ASCII', () => {
    for (const q of ['npm', 'src/', 'tri', 'Bash', 'git status', 'projet']) {
      const like = (sql: string, n: number) => (raw.prepare(sql).get(...Array(n).fill(`%${q}%`)) as { n: number }).n;
      expect(store.listCommands({ q }).total).toBe(like('select count(*) n from commands where command like ? or description like ?', 2));
      expect(store.listFiles({ q }).length).toBe(like('select count(distinct path) n from file_activities where path like ?', 1));
    }
  });

  it('retombe sur LIKE sous 3 caractères', () => {
    expect(store.listCommands({ q: 'ls' }).items.map((c) => c.command)).toEqual(expect.arrayContaining(['ls -la', 'ls src']));
    expect(store.search('rm').commands.map((c) => c.command)).toContain('rm -f tmp/cache.json');
  });

  it('garde les index synchronisés : suppression, réimport et effacement complet', () => {
    checkIntegrity(raw);
    expect(store.search('gpt-5-codex').sessions.length + store.search('git status').commands.length).toBeGreaterThan(0);
    store.deleteSession('codex:0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b');
    checkIntegrity(raw);
    expect(store.search('git status').commands).toHaveLength(0);
    store.importText({ fileName: 'b2.jsonl', text: codex + '\n', source: 'upload' });
    checkIntegrity(raw);
    expect(store.search('git status').commands).toHaveLength(1);
    store.deleteAll();
    checkIntegrity(raw);
    expect(store.search('npm test').commands).toHaveLength(0);
  });
});

describe('migration FTS5 sur une base existante', () => {
  it('indexe les données déjà présentes avant la migration', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'agenttrail-mig-'));
    try {
      // 1. Base « ancienne version » : migrations jusqu'à 0002 seulement.
      const old = path.join(dir, 'anciennes');
      cpSync(MIGRATIONS_DIR, old, { recursive: true });
      const journal = JSON.parse(readFileSync(path.join(old, 'meta', '_journal.json'), 'utf8')) as { entries: { tag: string }[] };
      const fts = journal.entries.find((e) => e.tag.includes('fts5'))!;
      journal.entries = journal.entries.filter((e) => e !== fts);
      writeFileSync(path.join(old, 'meta', '_journal.json'), JSON.stringify(journal));
      rmSync(path.join(old, `${fts.tag}.sql`));
      const file = path.join(dir, 'base.sqlite');
      const sqlite = new Database(file);
      sqlite.pragma('foreign_keys = ON');
      migrate(drizzle(sqlite, { schema }), { migrationsFolder: old });
      new Store(drizzle(sqlite, { schema }) as never).importText({ fileName: 'a.jsonl', text: sample, source: 'upload' });
      expect(sqlite.prepare("select count(*) n from sqlite_master where name = 'events_fts'").get()).toEqual({ n: 0 });
      sqlite.close();

      // 2. Ouverture par la nouvelle version : la migration crée et remplit les index.
      const db = openDatabase(file);
      const s = new Store(db);
      checkIntegrity(db.$client);
      expect(s.search('ecriture').events.length).toBeGreaterThan(0);
      expect(s.listCommands({ q: 'npm te' }).total).toBe(1);
      db.$client.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
