import { readFileSync } from 'node:fs';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../server/app';
import { openDatabase } from '../../server/db/client';
import { compareSessions, normalizeCommand, normalizePath } from '../../server/services/compare';
import { Store } from '../../server/services/store';

const fixture = (name: string) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8');
const CLAUDE = 'claude-code:sess-0001';
const CODEX = 'codex:0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const AIDER = 'aider:aider-2026-03-01T10-00-00';

let store: Store;
beforeEach(() => {
  store = new Store(openDatabase(':memory:'));
  store.importText({ fileName: 'a.jsonl', text: fixture('claude-code-sample.jsonl'), source: 'upload' });
  store.importText({ fileName: 'b.jsonl', text: fixture('codex-sample.jsonl'), source: 'upload' });
  store.importText({ fileName: '.aider.chat.history.md', text: fixture('aider-sample.chat.history.md'), source: 'upload' });
});

describe('comparaison de sessions', () => {
  it('normalise commandes et chemins sans les dénaturer', () => {
    expect(normalizeCommand('  npm   test\n')).toBe('npm test');
    expect(normalizePath('/home/dev/projet/src/tri.ts', '/home/dev/projet')).toBe('src/tri.ts');
    expect(normalizePath('/home/dev/projet/src/tri.ts', '/home/dev/projet/')).toBe('src/tri.ts');
    expect(normalizePath('/home/dev/projet-bis/x.ts', '/home/dev/projet')).toBe('/home/dev/projet-bis/x.ts'); // pas un préfixe de dossier
    expect(normalizePath('./src/tri.py', null)).toBe('src/tri.py');
    expect(normalizePath('C:\\dev\\p\\a.ts', 'C:\\dev\\p')).toBe('a.ts');
  });

  it('reprend les résumés et la répartition des événements de chaque session', () => {
    const c = compareSessions(store, CLAUDE, CODEX)!;
    expect(c.a).toEqual(store.getSession(CLAUDE));
    expect(c.b).toEqual(store.getSession(CODEX));
    for (const side of ['a', 'b'] as const) {
      const events = store.listEvents(c[side].id);
      expect(c.categories.reduce((n, x) => n + x[side], 0)).toBe(events.length);
      for (const x of c.categories) expect(x[side]).toBe(events.filter((e) => e.category === x.category).length);
    }
    expect(c.categories.every((x) => x.a + x.b > 0)).toBe(true);
  });

  it('compte exécutions, échecs et issues inconnues, communes d’abord', () => {
    const c = compareSessions(store, CLAUDE, CODEX)!;
    const total = (side: 'a' | 'b') => c.commands.reduce((n, x) => n + x[side].runs, 0);
    expect(total('a')).toBe(store.getSession(CLAUDE)!.commandsCount);
    expect(total('b')).toBe(store.getSession(CODEX)!.commandsCount);
    expect(c.commandsTotal).toBe(c.commands.length);
    const groups = c.commands.map((x) => (x.a.runs && x.b.runs ? 0 : x.a.runs ? 1 : 2));
    expect([...groups].sort()).toEqual(groups);
    const npm = c.commands.find((x) => x.command === 'npm test')!;
    expect(npm.a).toMatchObject({ runs: 1, errors: 1 });
    expect(npm.b.runs).toBe(1); // aussi lancée dans la session Codex : commande commune
    expect(groups[c.commands.indexOf(npm)]).toBe(0);
    // Les commandes Aider n'ont pas d'issue enregistrée : « inconnue », pas « réussie ».
    const withAider = compareSessions(store, CLAUDE, AIDER)!;
    expect(withAider.commands.filter((x) => x.b.runs).every((x) => x.b.unknown === x.b.runs && x.b.errors === 0)).toBe(true);
  });

  it('rapproche les fichiers par chemin relatif au projet', () => {
    const c = compareSessions(store, CLAUDE, AIDER)!;
    const tri = c.files.find((f) => f.path === 'src/tri.ts');
    expect(tri?.a.length).toBeGreaterThan(0);
    expect(c.files.find((f) => f.path === 'src/tri.py')).toMatchObject({ a: [], b: ['edit'] });
    expect(c.files.every((f) => !f.path.startsWith('/home/dev/projet/'))).toBe(true);
    // Une session comparée à elle-même : tout est commun.
    const same = compareSessions(store, CLAUDE, CLAUDE)!;
    expect(same.files.every((f) => f.a.length > 0 && f.b.length > 0)).toBe(true);
    expect(same.commands.every((x) => x.a.runs === x.b.runs)).toBe(true);
  });

  it('répond via /api/compare et refuse une session inconnue', async () => {
    const app = createApp(store);
    const local = (r: request.Test) => r.set('Host', '127.0.0.1');
    const ok = await local(request(app).get('/api/compare').query({ a: CLAUDE, b: CODEX }));
    expect(ok.status).toBe(200);
    expect(ok.body.a.id).toBe(CLAUDE);
    expect((await local(request(app).get('/api/compare').query({ a: CLAUDE, b: 'inconnue' }))).status).toBe(404);
    expect((await local(request(app).get('/api/compare').query({ a: CLAUDE }))).status).toBe(400);
  });
});
