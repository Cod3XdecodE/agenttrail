import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../server/app';
import { openDatabase } from '../../server/db/client';
import { Store } from '../../server/services/store';
import { FolderWatcher } from '../../server/services/watcher';

const sample = readFileSync(new URL('../fixtures/claude-code-sample.jsonl', import.meta.url), 'utf8');
const codex = readFileSync(new URL('../fixtures/codex-sample.jsonl', import.meta.url), 'utf8');
const sub = readFileSync(new URL('../fixtures/claude-code-subagent.jsonl', import.meta.url), 'utf8');
const sampleLines = sample.split('\n').filter((l) => l.trim());

let root: string;
let store: Store;
let watcher: FolderWatcher;
let projects: string;
let codexDay: string;

/** Force une date de modification distincte (certains systèmes de fichiers arrondissent). */
let clock = Date.now() / 1000 - 3600;
const touch = (f: string) => utimesSync(f, (clock += 5), clock);

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'agenttrail-surv-'));
  projects = path.join(root, 'projects', '-home-dev-projet');
  codexDay = path.join(root, 'codex', 'sessions', '2026', '03', '02');
  mkdirSync(projects, { recursive: true });
  mkdirSync(codexDay, { recursive: true });
  store = new Store(openDatabase(':memory:'));
  store.saveSettings({ claudeProjectsDir: path.join(root, 'projects'), codexSessionsDir: path.join(root, 'codex', 'sessions'), watchEnabled: true });
  watcher = new FolderWatcher(store, 60_000);
});
afterEach(() => {
  watcher.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('surveillance des dossiers locaux', () => {
  it('est désactivée par défaut et n’importe rien tant qu’elle l’est', async () => {
    const fresh = new Store(openDatabase(':memory:'));
    expect(fresh.getSettings().watchEnabled).toBe(false);
    store.saveSettings({ watchEnabled: false });
    await watcher.tick();
    writeFileSync(path.join(projects, 'sess-0001.jsonl'), sample);
    await watcher.tick();
    expect(store.sessionCount()).toBe(0);
    expect(watcher.status()).toMatchObject({ enabled: false, lastCheckAt: null, importedFiles: 0 });
  });

  it('relève l’existant au premier passage, puis importe les fichiers nouveaux', async () => {
    writeFileSync(path.join(projects, 'deja-la.jsonl'), sample.replaceAll('sess-0001', 'sess-ancienne'));
    await watcher.tick();
    expect(store.sessionCount()).toBe(0); // état de référence : aucun import massif
    expect(watcher.status().lastCheckAt).not.toBeNull();

    writeFileSync(path.join(projects, 'sess-0001.jsonl'), sample);
    writeFileSync(path.join(codexDay, 'rollout-2026-03-02T09-00-00-0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b.jsonl.zst'), zlib.zstdCompressSync(Buffer.from(codex)));
    await watcher.tick();
    expect(store.listSessions().map((s) => s.id).sort()).toEqual(['claude-code:sess-0001', 'codex:0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b']);
    expect(watcher.status()).toMatchObject({ enabled: true, importedFiles: 2, lastError: null });

    await watcher.tick(); // rien n'a changé : aucun réimport
    expect(watcher.status().importedFiles).toBe(2);
    expect(store.listImports()).toHaveLength(2);
  });

  it('complète une session en cours d’écriture, ligne incomplète comprise', async () => {
    const file = path.join(projects, 'sess-0001.jsonl');
    await watcher.tick();
    const cut = sampleLines.slice(0, 10).join('\n');
    writeFileSync(file, `${cut}\n${sampleLines[10]!.slice(0, 25)}`); // l'agent écrit encore
    touch(file);
    await watcher.tick();
    const first = store.getSession('claude-code:sess-0001')!.eventsCount;
    expect(first).toBeGreaterThan(0);

    writeFileSync(file, sample); // la ligne est terminée, la session continue
    touch(file);
    await watcher.tick();
    const full = new Store(openDatabase(':memory:'));
    full.importText({ fileName: 'ref.jsonl', text: sample, source: 'upload' });
    const ref = full.getSession('claude-code:sess-0001')!;
    const s = store.getSession('claude-code:sess-0001')!;
    expect(s.eventsCount).toBe(ref.eventsCount);
    expect(s.commandsCount).toBe(ref.commandsCount);
    expect(s.tokens).toEqual(ref.tokens);
  });

  it('suit les sous-agents qui travaillent pendant que la session parente ne change pas', async () => {
    writeFileSync(path.join(projects, 'sess-0001.jsonl'), sample);
    await watcher.tick();
    const subDir = path.join(projects, 'sess-0001', 'subagents');
    mkdirSync(subDir, { recursive: true });
    writeFileSync(path.join(subDir, 'agent-a7c1e9.jsonl'), sub);
    await watcher.tick();
    const ev = store.listEvents('claude-code:sess-0001');
    expect(ev.filter((e) => (e.details as { agentId?: string } | null)?.agentId === 'a7c1e9')).toHaveLength(5);
  });

  it('ne suit pas les liens symboliques et respecte la taille maximale', async () => {
    writeFileSync(path.join(root, 'dehors.jsonl'), sample.replaceAll('sess-0001', 'sess-dehors'));
    await watcher.tick();
    symlinkSync(path.join(root, 'dehors.jsonl'), path.join(projects, 'lien.jsonl'));
    store.saveSettings({ maxImportMb: 1 });
    writeFileSync(path.join(projects, 'enorme.jsonl'), `${sampleLines[0]}\n`.repeat(Math.ceil(1.2 * 1048576 / (sampleLines[0]!.length + 1))));
    await watcher.tick();
    expect(store.sessionCount()).toBe(0);
    expect(watcher.status().lastError).toMatch(/enorme\.jsonl/);
  });

  it('repart d’un nouvel état de référence après une désactivation', async () => {
    await watcher.tick();
    store.saveSettings({ watchEnabled: false });
    await watcher.tick();
    writeFileSync(path.join(projects, 'sess-0001.jsonl'), sample);
    store.saveSettings({ watchEnabled: true });
    await watcher.tick(); // ce fichier est apparu pendant la désactivation : il fait partie de l'existant
    expect(store.sessionCount()).toBe(0);
    appendFileSync(path.join(projects, 'sess-0001.jsonl'), '\n');
    touch(path.join(projects, 'sess-0001.jsonl'));
    await watcher.tick();
    expect(store.sessionCount()).toBe(1);
  });

  it('n’exécute jamais deux passages en même temps', async () => {
    writeFileSync(path.join(projects, 'sess-0001.jsonl'), sample);
    const a = watcher.tick();
    expect(watcher.tick()).toBe(a);
    await a;
  });

  it('expose son état dans /health et s’active depuis /settings', async () => {
    store.saveSettings({ watchEnabled: false });
    const app = createApp(store, { watcher });
    const local = (r: request.Test) => r.set('Host', '127.0.0.1');
    expect((await local(request(app).get('/api/health'))).body.watch).toMatchObject({ enabled: false, intervalSeconds: 60 });
    const put = await local(request(app).put('/api/settings')).set('Origin', 'http://127.0.0.1').send({ watchEnabled: true });
    expect(put.body.watchEnabled).toBe(true);
    await watcher.tick();
    expect((await local(request(app).get('/api/health'))).body.watch).toMatchObject({ enabled: true });
    expect((await local(request(app).get('/api/health'))).body.watch.lastCheckAt).not.toBeNull();
    const bad = await local(request(app).put('/api/settings')).set('Origin', 'http://127.0.0.1').send({ watchEnabled: 'oui' });
    expect(bad.status).toBe(400);
  });
});
