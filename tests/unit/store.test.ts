import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../../server/db/client';
import { buildDemoFiles } from '../../server/services/demo';
import { previewRedactions, toMarkdown, sessionBundle } from '../../server/services/export';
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

  it('exporte toutes les commandes, au-delà de 500', () => {
    const lines = Array.from({ length: 620 }, (_, i) =>
      JSON.stringify({
        type: 'assistant',
        sessionId: 'longue',
        uuid: `u${i}`,
        timestamp: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
        message: { id: `m${i}`, role: 'assistant', content: [{ type: 'tool_use', id: `t${i}`, name: 'Bash', input: { command: `echo ${i}` } }] },
      }),
    );
    store.importText({ fileName: 'longue.jsonl', text: lines.join('\n'), source: 'upload' });
    const commands = sessionBundle(store, 'claude-code:longue')!.commands.map((c) => c.command);
    expect(new Set(commands).size).toBe(620);
    expect(store.listCommands({ limit: 9999 }).items).toHaveLength(500); // l'API reste paginée
  });

  it('importe une session dans une transaction', () => {
    const r = store.importText({ fileName: 'a.jsonl', text: sample, source: 'upload' });
    expect(r.status).toBe('partial'); // une ligne invalide
    expect(r.sessionsCount).toBe(1);
    expect(r.eventsCount).toBe(24);
    expect(r.newEventsCount).toBe(24);
    const s = store.getSession('claude-code:sess-0001')!;
    expect(s.title).toBe('Fonction de tri');
    expect(s.tokens).toEqual({ input: 15, output: 27, cacheRead: 300, cacheWrite: 50, reasoning: null });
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
    expect(store.saveSettings({ maxImportMb: 10, claudeProjectsDir: '/tmp/x' })).toEqual({ maxImportMb: 10, claudeProjectsDir: '/tmp/x', codexSessionsDir: '', aiderProjectsDir: '', watchEnabled: false });
    expect(store.saveSettings({ codexSessionsDir: '/tmp/codex' }).codexSessionsDir).toBe('/tmp/codex');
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

describe('stockage SQLite · sessions Codex CLI', () => {
  const codex = readFileSync(new URL('../fixtures/codex-sample.jsonl', import.meta.url), 'utf8');
  const id = 'codex:0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

  it('importe une session Codex à côté d’une session Claude Code', () => {
    store.importText({ fileName: 'claude.jsonl', text: sample, source: 'upload' });
    const r = store.importText({ fileName: 'rollout-2026-03-02T10-00-00-0199a1b2.jsonl', text: codex, source: 'upload' });
    expect(r.status).toBe('partial'); // une ligne invalide
    expect(r.eventsCount).toBe(25);
    const s = store.getSession(id)!;
    expect(s.adapter).toBe('codex');
    expect(s.model).toBe('gpt-5-codex');
    expect(s.commandsCount).toBe(5);
    expect(s.filesCount).toBe(3);
    expect(s.errorsCount).toBe(3);
    expect(store.sessionCount()).toBe(2);
  });

  it('complète une session Codex qui a grandi sans dupliquer les événements', () => {
    const lines = codex.trim().split('\n');
    store.importText({ fileName: 'r.jsonl', text: lines.slice(0, 11).join('\n'), source: 'upload' });
    store.importText({ fileName: 'r.jsonl', text: codex, source: 'upload' });
    expect(store.listEvents(id)).toHaveLength(25);
    expect(store.getSession(id)!.tokens?.output).toBe(300);
    // Réimporter une copie plus ancienne ne fait pas baisser le total connu.
    store.importText({ fileName: 'ancien.jsonl', text: lines.slice(0, 11).join('\n') + '\n', source: 'upload' });
    expect(store.getSession(id)!.tokens?.output).toBe(300);
  });

  it('masque la clé présente dans la session à l’export', () => {
    store.importText({ fileName: 'r.jsonl', text: codex, source: 'upload' });
    expect(previewRedactions(store, id)!.length).toBeGreaterThan(0);
    const key = 'Exemple-Fictif-2026';
    expect(JSON.stringify(store.listEvents(id))).toContain(key); // présente dans les données locales
    const bundle = sessionBundle(store, id)!;
    expect(JSON.stringify(bundle)).not.toContain(key);
    expect(toMarkdown(bundle)).not.toContain(key);
  });
});

describe('stockage SQLite · sous-agents', () => {
  let parentOrder: string[] = [];
  const listParent = () => parentOrder;
  const sub = readFileSync(new URL('../fixtures/claude-code-subagent.jsonl', import.meta.url), 'utf8');

  it('intercale le sous-agent par horodatage et additionne les jetons', () => {
    store.importText({ fileName: 'sess-0001.jsonl', text: sample, source: 'upload' });
    const before = store.getSession('claude-code:sess-0001')!;
    parentOrder = store.listEvents('claude-code:sess-0001').map((e) => e.id);
    store.importText({ fileName: 'agent-a7c1e9.jsonl', text: sub, source: 'upload' });
    const s = store.getSession('claude-code:sess-0001')!;
    expect(s.title).toBe('Fonction de tri');
    expect(s.eventsCount).toBe(before.eventsCount + 5);
    expect(s.tokens).toEqual({ input: 15 + 5, output: 27 + 20, cacheRead: 300 + 90, cacheWrite: 50 + 8, reasoning: null });
    const ev = store.listEvents('claude-code:sess-0001');
    expect(ev.map((e) => e.seq)).toEqual(ev.map((_, i) => i));
    const stamps = ev.map((e) => e.timestamp).filter((x): x is string => x !== null);
    expect([...stamps].sort()).toEqual(stamps);
    const side = ev.map((e, i) => ((e.details as { agentId?: string } | null)?.agentId === 'a7c1e9' ? i : -1)).filter((i) => i >= 0);
    expect(side).toHaveLength(5);
    expect(side[0]).toBeGreaterThan(0); // après le début de la session parente…
    expect(side[4]).toBeLessThan(ev.length - 1); // …qui reprend ensuite.
    // Un événement sans horodatage du parent reste à sa place relative dans son fichier.
    const parentOnly = ev.filter((e) => (e.details as { agentId?: string } | null)?.agentId !== 'a7c1e9').map((e) => e.id);
    expect(parentOnly).toEqual(before.eventsCount ? listParent() : []);
    // Réimporter les deux fichiers ne change rien.
    store.importText({ fileName: 'copie-parent.jsonl', text: sample + '\n', source: 'upload' });
    store.importText({ fileName: 'copie-agent.jsonl', text: sub + '\n', source: 'upload' });
    expect(store.getSession('claude-code:sess-0001')!.tokens?.output).toBe(47);
    expect(store.listEvents('claude-code:sess-0001')).toHaveLength(s.eventsCount);
  });
});
