import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../server/app';
import { openDatabase } from '../../server/db/client';
import { Store } from '../../server/services/store';

const sample = readFileSync(new URL('../fixtures/claude-code-sample.jsonl', import.meta.url), 'utf8');
const codexSample = readFileSync(new URL('../fixtures/codex-sample.jsonl', import.meta.url), 'utf8');
const SECRET = 'sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

let store: Store;
let app: ReturnType<typeof createApp>;
let root: string;

beforeEach(() => {
  store = new Store(openDatabase(':memory:'));
  app = createApp(store);
  root = mkdtempSync(path.join(os.tmpdir(), 'agenttrail-'));
  mkdirSync(path.join(root, 'projects', '-home-dev-projet'), { recursive: true });
  writeFileSync(path.join(root, 'projects', '-home-dev-projet', 'sess-0001.jsonl'), sample);
  writeFileSync(path.join(root, 'secret.jsonl'), sample);
  store.saveSettings({ claudeProjectsDir: path.join(root, 'projects'), codexSessionsDir: path.join(root, 'codex', 'sessions') });
});

const local = (r: request.Test) => r.set('Host', '127.0.0.1');

describe('API', () => {
  it('répond à /health', async () => {
    const res = await local(request(app).get('/api/health'));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, sessions: 0, localSourceAvailable: true });
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
  });

  it('refuse un hôte non local (DNS rebinding)', async () => {
    const res = await request(app).get('/api/health').set('Host', 'evil.example');
    expect(res.status).toBe(403);
  });

  it('refuse une origine externe pour les écritures', async () => {
    const res = await local(request(app).post('/api/demo')).set('Origin', 'https://evil.example');
    expect(res.status).toBe(403);
  });

  it('importe un fichier envoyé', async () => {
    const res = await local(request(app).post('/api/import')).set('X-File-Name', encodeURIComponent('ma session.jsonl')).set('Content-Type', 'application/x-ndjson').send(sample);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'partial', sessionsCount: 1, eventsCount: 24, fileName: 'ma session.jsonl' });
    const dup = await local(request(app).post('/api/import')).set('Content-Type', 'application/x-ndjson').send(sample);
    expect(dup.body.status).toBe('duplicate');
  });

  it('renvoie une erreur claire pour un fichier invalide', async () => {
    const res = await local(request(app).post('/api/import')).set('Content-Type', 'application/x-ndjson').send('n’importe quoi');
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/Format non reconnu/);
  });

  it('limite la taille des fichiers', async () => {
    store.saveSettings({ maxImportMb: 1 });
    const big = 'x'.repeat(1024 * 1024 + 10);
    const res = await local(request(app).post('/api/import')).set('Content-Type', 'application/x-ndjson').send(big);
    expect(res.status).toBe(413);
    expect(res.body.error).toMatch(/trop volumineux/);
  });

  it('découvre et importe les sessions locales', async () => {
    const d = await local(request(app).get('/api/discover'));
    expect(d.body.files).toHaveLength(1);
    expect(d.body.files[0].project).toBe('/home/dev/projet');
    const res = await local(request(app).post('/api/discover/import')).send({ paths: [d.body.files[0].path] });
    expect(res.body[0].status).toBe('partial');
    const again = await local(request(app).get('/api/discover'));
    expect(again.body.files[0].imported).toBe(true);
  });

  it('importe les sous-agents avec leur session, sans suivre les liens', async () => {
    const sub = readFileSync(new URL('../fixtures/claude-code-subagent.jsonl', import.meta.url), 'utf8');
    const dir = path.join(root, 'projects', '-home-dev-projet', 'sess-0001', 'subagents');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'agent-a7c1e9.jsonl'), sub);
    writeFileSync(path.join(dir, 'agent-a7c1e9.meta.json'), '{}');
    symlinkSync(path.join(root, 'secret.jsonl'), path.join(dir, 'agent-lien.jsonl'));
    const d = await local(request(app).get('/api/discover'));
    const f = d.body.files.find((x: { agent: string }) => x.agent === 'claude-code');
    expect(f.subagents).toBe(1);
    const res = await local(request(app).post('/api/discover/import')).send({ paths: [f.path] });
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({ status: 'partial', subagents: 1, eventsCount: 24 + 5 });
    expect(store.listEvents('claude-code:sess-0001').filter((e) => (e.details as { agentId?: string } | null)?.agentId === 'a7c1e9')).toHaveLength(5);
  });

  it('bloque les chemins hors du dossier autorisé', async () => {
    symlinkSync(path.join(root, 'secret.jsonl'), path.join(root, 'projects', 'lien.jsonl'));
    const attempts = ['../secret.jsonl', path.join(root, 'secret.jsonl'), '/etc/passwd', 'lien.jsonl', path.join(root, 'projects', '-home-dev-projet')];
    const res = await local(request(app).post('/api/discover/import')).send({ paths: attempts });
    expect(res.status).toBe(200);
    expect(res.body.map((r: { status: string }) => r.status)).toEqual(attempts.map(() => 'failed'));
    expect(store.sessionCount()).toBe(0);
  });

  it('valide les paramètres', async () => {
    expect((await local(request(app).get('/api/stats/analytics?period=1an'))).status).toBe(400);
    expect((await local(request(app).put('/api/settings')).send({ maxImportMb: -3 })).status).toBe(400);
    expect((await local(request(app).put('/api/settings')).send({ inconnu: 1 })).status).toBe(400);
    expect((await local(request(app).get('/api/sessions/absente'))).status).toBe(404);
  });

  describe('exportation', () => {
    const id = encodeURIComponent('claude-code:sess-0001');
    beforeEach(() => {
      store.importText({ fileName: 'a.jsonl', text: sample, source: 'upload' });
    });

    it('prévisualise les éléments masqués', async () => {
      const res = await local(request(app).get(`/api/export/${id}/preview`));
      expect(res.body).toHaveLength(1);
      expect(res.body[0].label).toBe('Clé API Anthropic');
      expect(JSON.stringify(res.body)).not.toContain(SECRET);
    });

    it.each(['json', 'md', 'html'])('masque les secrets en %s', async (format) => {
      const res = await local(request(app).get(`/api/export/${id}/${format}`)).buffer(true).parse((r, cb) => {
        let data = '';
        r.on('data', (c: Buffer) => (data += c.toString()));
        r.on('end', () => cb(null, data));
      });
      expect(res.status).toBe(200);
      expect(res.headers['content-disposition']).toContain('attachment');
      expect(res.body).not.toContain(SECRET);
      expect(res.body).toContain('[MASQUÉ]');
    });

    it('échappe le HTML dans le rapport autonome', async () => {
      const res = await local(request(app).get(`/api/export/${id}/html`));
      expect(res.text).not.toContain("<script>alert('xss')</script>");
      expect(res.text).toContain('&lt;script&gt;');
      expect(res.text).not.toMatch(/<script|<link|https?:\/\/[^"]*\.(js|css)/);
    });

    it('exporte les statistiques en CSV sans injection de formule', async () => {
      store.importText({ fileName: 'b.jsonl', text: sample.replaceAll('Fonction de tri', '=HYPERLINK(1)').replaceAll('sess-0001', 'sess-0002'), source: 'upload' });
      const res = await local(request(app).get('/api/export/stats.csv'));
      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.text.split('\r\n')[0]).toContain('id,titre');
      expect(res.text).toContain("'=HYPERLINK(1)");
    });
  });

  it('ne fournit aucune route d’exécution de commande', async () => {
    for (const p of ['/api/commands/run', '/api/exec', '/api/commands/1/execute']) {
      expect((await local(request(app).post(p))).status).toBe(404);
    }
  });
});

describe('API · sessions Codex locales', () => {
  const THREAD = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
  const name = `rollout-2026-03-02T10-00-00-${THREAD}.jsonl`;
  let sessions: string;

  beforeEach(() => {
    sessions = path.join(root, 'codex', 'sessions');
    mkdirSync(path.join(sessions, '2026', '03', '02'), { recursive: true });
    writeFileSync(path.join(sessions, '2026', '03', '02', name), codexSample);
  });

  it('trouve les sessions rangées par date et lit le projet dans session_meta', async () => {
    const d = await local(request(app).get('/api/discover'));
    const codex = d.body.files.filter((f: { agent: string }) => f.agent === 'codex');
    expect(codex).toHaveLength(1);
    expect(codex[0]).toMatchObject({ fileName: name, project: '/home/dev/projet', compressed: false, imported: false });
    expect(d.body.sources.map((s: { agent: string; available: boolean }) => [s.agent, s.available])).toEqual([
      ['claude-code', true],
      ['codex', true],
      ['aider', false], // aucun dossier Aider configuré
    ]);
    const res = await local(request(app).post('/api/discover/import')).send({ paths: [codex[0].path] });
    expect(res.body[0]).toMatchObject({ status: 'partial', adapter: 'codex' });
    const again = await local(request(app).get('/api/discover'));
    expect(again.body.files.find((f: { agent: string }) => f.agent === 'codex').imported).toBe(true);
    expect((await local(request(app).get('/api/health'))).body.localSources[1]).toMatchObject({ agent: 'codex', available: true });
  });

  it('décompresse les sessions .jsonl.zst, y compris archivées', async () => {
    const archived = path.join(root, 'codex', 'archived_sessions');
    mkdirSync(archived);
    const other = codexSample.replace(THREAD, '0199a1b2-0000-7e5f-8a9b-0c1d2e3f4a5b');
    writeFileSync(path.join(archived, 'rollout-2026-01-01T09-00-00-0199a1b2-0000-7e5f-8a9b-0c1d2e3f4a5b.jsonl.zst'), zlib.zstdCompressSync(Buffer.from(other)));
    const d = await local(request(app).get('/api/discover'));
    const zst = d.body.files.find((f: { compressed: boolean }) => f.compressed);
    expect(zst).toMatchObject({ agent: 'codex', project: 'Session Codex compressée' });
    const res = await local(request(app).post('/api/discover/import')).send({ paths: [zst.path] });
    expect(res.body[0]).toMatchObject({ status: 'partial', sessionsCount: 1, eventsCount: 25 });
    expect(res.body[0].fileName).toMatch(/\.jsonl$/);
    expect(store.getSession('codex:0199a1b2-0000-7e5f-8a9b-0c1d2e3f4a5b')).toBeTruthy();
  });

  it('refuse une archive qui dépasse la limite une fois décompressée', async () => {
    store.saveSettings({ maxImportMb: 1 });
    const big = zlib.zstdCompressSync(Buffer.from(codexSample + 'x'.repeat(2 * 1048576)));
    const file = path.join(sessions, 'rollout-2026-03-03T10-00-00-0199a1b2-1111-7e5f-8a9b-0c1d2e3f4a5b.jsonl.zst');
    writeFileSync(file, big);
    expect(big.length).toBeLessThan(1048576);
    const res = await local(request(app).post('/api/discover/import')).send({ paths: [file] });
    expect(res.body[0]).toMatchObject({ status: 'failed' });
    expect(res.body[0].error).toMatch(/trop volumineux/);
  });

  it('ignore les liens symboliques et bloque les chemins hors du dossier Codex', async () => {
    writeFileSync(path.join(root, 'codex', 'rollout-hors.jsonl'), codexSample);
    writeFileSync(path.join(root, 'codex', 'history.jsonl'), '{}');
    symlinkSync(path.join(root, 'codex', 'rollout-hors.jsonl'), path.join(sessions, 'rollout-2026-03-04T10-00-00-0199a1b2-2222-7e5f-8a9b-0c1d2e3f4a5b.jsonl'));
    const d = await local(request(app).get('/api/discover'));
    expect(d.body.files.filter((f: { agent: string }) => f.agent === 'codex')).toHaveLength(1);
    const attempts = [
      path.join(root, 'codex', 'rollout-hors.jsonl'),
      path.join(root, 'codex', 'history.jsonl'),
      path.join(sessions, '..', 'rollout-hors.jsonl'),
      path.join(sessions, 'rollout-2026-03-04T10-00-00-0199a1b2-2222-7e5f-8a9b-0c1d2e3f4a5b.jsonl'),
      path.join(sessions, '2026'),
    ];
    const res = await local(request(app).post('/api/discover/import')).send({ paths: attempts });
    expect(res.body.map((r: { status: string }) => r.status)).toEqual(attempts.map(() => 'failed'));
    expect(store.sessionCount()).toBe(0);
  });
});
