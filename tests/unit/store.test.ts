import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../../server/db/client';
import { buildDemoFiles } from '../../server/services/demo';
import { commandKey, periodCutoff, Store } from '../../server/services/store';

const sample = readFileSync(new URL('../fixtures/claude-code-sample.jsonl', import.meta.url), 'utf8');

let store: Store;
beforeEach(() => {
  store = new Store(openDatabase(':memory:'));
});

describe('stockage SQLite', () => {
  it('applique les migrations et démarre vide', () => {
    expect(store.sessionCount()).toBe(0);
    expect(store.overview().sessions).toBe(0);
  });

  it('importe une session dans une transaction', () => {
    const r = store.importText({ fileName: 'a.jsonl', text: sample, source: 'upload' });
    expect(r.status).toBe('partial'); // une ligne invalide
    expect(r.sessionsCount).toBe(1);
    expect(r.eventsCount).toBe(24);
    expect(r.newEventsCount).toBe(24);
    const s = store.getSession('claude-code:sess-0001')!;
    expect(s.title).toBe('Fonction de tri');
    expect(s.commandsCount).toBe(4);
    expect(s.filesCount).toBe(3);
    expect(s.errorsCount).toBe(3);
    expect(s.durationMs).toBe(100_000);
  });

  it('détecte les doublons exacts', () => {
    store.importText({ fileName: 'a.jsonl', text: sample, source: 'upload' });
    const again = store.importText({ fileName: 'copie.jsonl', text: sample, source: 'upload' });
    expect(again.status).toBe('duplicate');
    expect(store.listEvents('claude-code:sess-0001')).toHaveLength(24);
  });

  it('complète une session qui a grandi sans dupliquer les événements', () => {
    const lines = sample.trim().split('\n');
    store.importText({ fileName: 'a.jsonl', text: lines.slice(0, 12).join('\n'), source: 'upload' });
    const first = store.listEvents('claude-code:sess-0001').length;
    const r = store.importText({ fileName: 'a.jsonl', text: sample, source: 'upload' });
    expect(r.status).toBe('partial');
    expect(store.listEvents('claude-code:sess-0001')).toHaveLength(24);
    expect(r.newEventsCount).toBe(24 - first);
  });

  it('enregistre les échecs d’analyse dans l’historique', () => {
    const r = store.importText({ fileName: 'x.jsonl', text: '{"a":1}', source: 'upload' });
    expect(r.status).toBe('failed');
    expect(r.error).toMatch(/Format non reconnu/);
    expect(store.listImports()[0]!.status).toBe('failed');
    expect(store.sessionCount()).toBe(0);
  });

  it('calcule les statistiques à partir des données', () => {
    store.importText({ fileName: 'a.jsonl', text: sample, source: 'upload' });
    const o = store.overview();
    expect(o).toMatchObject({ sessions: 1, events: 24, commands: 4, filesModified: 3, errors: 3, hasDemo: false });
    expect(o.successes).toBe(store.listEvents('claude-code:sess-0001').filter((e) => e.category === 'success').length);
    expect(o.avgDurationMs).toBe(100_000);
    const a = store.analytics('all');
    expect(a.events).toBe(24);
    expect(a.topFiles[0]).toEqual({ path: '/home/dev/projet/src/tri.ts', count: 2 });
    expect(a.topCommands.map((c) => c.command)).toContain('npm test');
    // Données de mars 2026 : hors de la fenêtre de 24 h par rapport à une date plus tardive.
    expect(store.analytics('24h', new Date('2026-06-01')).events).toBe(0);
    expect(store.analytics('24h', new Date('2026-03-01T12:00:00Z')).events).toBe(24);
  });

  it('filtre fichiers et commandes', () => {
    store.importText({ fileName: 'a.jsonl', text: sample, source: 'upload' });
    expect(store.listFiles({ operation: 'delete' }).map((f) => f.path)).toEqual(['/home/dev/projet/tmp/cache.json']);
    expect(store.listFiles({ q: 'index' })).toHaveLength(1);
    expect(store.listCommands({ status: 'error' }).items.map((c) => c.command)).toEqual(['npm test']);
    expect(store.listCommands({ status: 'unknown' }).total).toBe(1);
    expect(store.listCommands({ q: 'npm' }).total).toBe(1);
    expect(store.fileActivities('/home/dev/projet/src/tri.ts')).toHaveLength(2);
  });

  it('recherche dans toutes les catégories', () => {
    store.importText({ fileName: 'a.jsonl', text: sample, source: 'upload' });
    const r = store.search('tri');
    expect(r.sessions).toHaveLength(1);
    expect(r.messages.length).toBeGreaterThan(0);
    expect(r.files.length).toBeGreaterThan(0);
    expect(store.search('npm test').commands).toHaveLength(1);
    // Les caractères joker de LIKE sont échappés.
    expect(store.search('%').sessions).toHaveLength(0);
  });

  it('charge et supprime les données de démonstration', () => {
    store.importText({ fileName: 'a.jsonl', text: sample, source: 'upload' });
    for (const f of buildDemoFiles()) store.importText({ ...f, source: 'demo', isDemo: true });
    expect(store.sessionCount()).toBe(4);
    expect(store.hasDemo()).toBe(true);
    expect(store.listSessions().filter((s) => s.isDemo).every((s) => s.title?.startsWith('[Démo]'))).toBe(true);
    expect(store.deleteDemo()).toBe(3);
    expect(store.sessionCount()).toBe(1);
  });

  it('supprime une session en cascade', () => {
    store.importText({ fileName: 'a.jsonl', text: sample, source: 'upload' });
    expect(store.deleteSession('claude-code:sess-0001')).toBe(true);
    expect(store.overview()).toMatchObject({ events: 0, commands: 0, filesModified: 0 });
  });

  it('enregistre les paramètres', () => {
    expect(store.getSettings().maxImportMb).toBe(50);
    expect(store.saveSettings({ maxImportMb: 10, claudeProjectsDir: '/tmp/x' })).toEqual({ maxImportMb: 10, claudeProjectsDir: '/tmp/x' });
  });
});

describe('utilitaires', () => {
  it('regroupe les commandes par programme', () => {
    expect(commandKey('npm run build')).toBe('npm run');
    expect(commandKey('cd app && git status')).toBe('git status');
    expect(commandKey('NODE_ENV=test vitest')).toBe('vitest');
    expect(commandKey('sudo apt install x')).toBe('apt');
  });
  it('calcule les bornes de période', () => {
    const now = new Date('2026-01-10T00:00:00Z');
    expect(periodCutoff('24h', now)).toBe('2026-01-09T00:00:00.000Z');
    expect(periodCutoff('7d', now)).toBe('2026-01-03T00:00:00.000Z');
    expect(periodCutoff('all', now)).toBeNull();
  });
});
