import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../server/app';
import { openDatabase } from '../../server/db/client';
import { editBlocks, splitBlocks, startTimestamp } from '../../server/parsers/aider';
import { parseHistory } from '../../server/parsers/index';
import { aiderSessionIds, discoverAiderSessions } from '../../server/services/discovery';
import { sessionBundle, toMarkdown } from '../../server/services/export';
import { Store } from '../../server/services/store';

const sample = readFileSync(new URL('../fixtures/aider-sample.chat.history.md', import.meta.url), 'utf8');

describe('adaptateur Aider · lecture', () => {
  const r = parseHistory(sample);
  const [s1, s2] = r.sessions;

  it('est détecté sans être du JSONL, et découpe une session par démarrage', () => {
    expect(r.adapter).toBe('aider');
    expect(r.warnings).toEqual([]);
    expect(r.sessions.map((s) => s.externalId)).toEqual(['aider-2026-03-01T10-00-00', 'aider-2026-03-01T11-30-00']);
    expect(s1!.startedAt).toBe(startTimestamp('2026-03-01', '10:00:00'));
    expect(s1!.endedAt).toBeNull(); // Aider ne date que le démarrage
  });

  it('lit les annonces de démarrage sans en faire des événements', () => {
    expect(s1!).toMatchObject({ agentVersion: '0.86.0', model: 'anthropic/claude-test-1', title: 'Ajoute une fonction de tri et teste-la.', tokens: null, projectPath: null });
    expect(s2!.model).toBe('openai/gpt-test');
    expect(s1!.events[0]).toMatchObject({ category: 'other', summary: 'Session Aider démarrée' });
    expect((s1!.events[0]!.details as { announcements: string[] }).announcements).toHaveLength(6);
    expect(s1!.events.some((e) => e.summary.startsWith('Aider v'))).toBe(false);
  });

  it('distingue messages, réponses du modèle et messages d’Aider', () => {
    const cats = (cat: string) => s1!.events.filter((e) => e.category === cat);
    expect(cats('user_message').map((e) => e.summary)).toEqual(['Ajoute une fonction de tri et teste-la.', 'Crée un fichier de notes.', '(message vide)']);
    expect(cats('assistant_message')).toHaveLength(2);
    // Titre et citation Markdown dans la réponse du modèle : pas de double espace final, donc pas des messages.
    const answer = (cats('assistant_message')[0]!.details as { text: string }).text;
    expect(answer).toContain('#### Étapes suivantes');
    expect(answer).toContain('> Une citation dans la réponse');
    expect(cats('error').map((e) => e.summary)).toEqual(['The LLM did not conform to the edit format.', 'Exception while updating files:']);
  });

  it('relève les commandes de l’utilisateur et celles proposées par le modèle, sans inventer leur résultat', () => {
    expect(s1!.commands.map((c) => [c.command, c.exitCode, c.isError, c.output])).toEqual([
      ['python -m pytest', null, null, null],
      ['ls -la', null, null, null],
      ['git status', null, null, null],
    ]);
    expect(s1!.events.filter((e) => e.category === 'command').map((e) => (e.details as { origin: string }).origin)).toEqual(['modèle', 'utilisateur', 'utilisateur']);
    expect(s1!.events.map((e) => e.summary)).toContain('Run shell command? → oui');
    expect(s1!.events.map((e) => e.summary)).toContain('Add command output to the chat? → non');
    expect(s1!.events.map((e) => e.summary)).toContain('Commande Aider : /add README.md');
  });

  it('relève les fichiers modifiés et leurs différences quand elles sont exactes', () => {
    expect(s1!.files.map((f) => [f.path, f.operation, f.diff])).toEqual([
      ['src/tri.py', 'edit', { kind: 'replace', oldText: 'def trier(valeurs):\n    pass', newText: 'def trier(valeurs):\n    return sorted(valeurs)' }],
      ['notes.md', 'edit', { kind: 'content', content: '# Notes\nmot_de_passe=Exemple-Fictif-2026' }],
      ['src/tri.py', 'edit', null], // deux blocs pour ce fichier : pas de différence unique
    ]);
    expect(s1!.events.find((e) => e.summary.startsWith('Commit'))).toMatchObject({ summary: 'Commit 1a2b3c4 · feat: ajoute une fonction de tri', toolName: 'git' });
  });

  it('garde un message d’Aider sur plusieurs lignes en un seul événement', () => {
    const tokens = s1!.events.filter((e) => e.summary.startsWith('Tokens:'));
    expect(tokens).toHaveLength(2);
    expect((tokens[1]!.details as { text: string }).text).toBe('Tokens: 3.0k sent, 1.2k cache write, 800 cache hit, 120 received.\nCost: $0.01 message, $0.02 session.');
  });

  it('donne des identifiants stables quand l’historique grandit', () => {
    const cut = sample.slice(0, sample.indexOf('#### Crée un fichier'));
    const early = parseHistory(cut).sessions[0]!;
    const ids = new Map(s1!.events.map((e) => [e.seq, e.id]));
    for (const e of early.events) expect(ids.get(e.seq)).toBe(e.id);
    expect(aiderSessionIds(sample)).toEqual(r.sessions.map((s) => s.externalId));
  });

  it('numérote deux sessions démarrées à la même seconde et signale les lignes orphelines', () => {
    const twice = `texte libre\n${sample.split('\n# aider chat started at 2026-03-01 11:30:00')[0]}\n# aider chat started at 2026-03-01 10:00:00\n\n#### Encore  \n`;
    const p = parseHistory(twice);
    expect(p.sessions.map((s) => s.externalId)).toEqual(['aider-2026-03-01T10-00-00', 'aider-2026-03-01T10-00-00-2']);
    expect(p.warnings[0]!.message).toMatch(/1 ligne\(s\) avant le premier en-tête/);
    expect(aiderSessionIds(twice)).toEqual(p.sessions.map((s) => s.externalId));
  });

  it('découpe les blocs et les éditions selon les marqueurs d’Aider', () => {
    expect(splitBlocks(['#### a  ', '#### b  ', '', 'réponse', '> outil  ', '> multi', 'fin  ']).map((b) => [b.kind, b.text])).toEqual([
      ['user', 'a\nb'],
      ['assistant', 'réponse'],
      ['tool', 'outil'],
      ['tool', 'multi\nfin'],
    ]);
    const e = editBlocks('`src/a.py`\n```python\n<<<<<<< SEARCH\nx\n=======\ny\n>>>>>>> REPLACE\n```');
    expect([...e.entries()]).toEqual([['src/a.py', [{ oldText: 'x', newText: 'y' }]]]);
  });
});

describe('adaptateur Aider · historique réel (Aider 0.86.2)', () => {
  // Écrit par Aider 0.86.2 lui-même (5 lancements, sans clé d'API) ; seul le chemin personnel
  // de la ligne de commande a été remplacé par /home/dev.
  const real = readFileSync(new URL('../fixtures/aider-real.chat.history.md', import.meta.url), 'utf8');
  const r = parseHistory(real);

  it('lit chaque lancement comme une session, avec version et modèle', () => {
    expect(r.adapter).toBe('aider');
    expect(r.warnings).toEqual([]);
    expect(r.sessions).toHaveLength(5);
    expect(r.sessions.every((s) => s.agentVersion === '0.86.2' && s.model === 'gpt-4o')).toBe(true);
    // Annonces, ligne de commande et question .gitignore précèdent le premier message.
    const ann = (r.sessions[0]!.events[0]!.details as { announcements: string[] }).announcements;
    expect(ann).toHaveLength(9);
    expect(ann[1]).toBe('Add .aider* to .gitignore (recommended)? (Y)es/(N)o [Yes]: y');
  });

  it('relève les commandes /run, ! et /test', () => {
    expect(r.sessions.flatMap((s) => s.commands.map((c) => c.command))).toEqual(['echo bonjour', 'ls -la', "python3 -c 'import sys; sys.exit(3)'"]);
    expect(r.sessions.flatMap((s) => s.events.filter((e) => e.category === 'command').map((e) => e.toolName))).toEqual(['/run', '!', '/test']);
  });

  it('classe les erreurs du fournisseur avec leur explication, une erreur par échec', () => {
    const last = r.sessions[4]!;
    expect(last.title).toBe('Ajoute une fonction de tri');
    const errors = last.events.filter((e) => e.category === 'error');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ status: 'error', summary: 'The API provider is not able to authenticate you. Check your API key.' });
    expect((errors[0]!.details as { text: string }).text).toMatch(/^litellm\.AuthenticationError: /);
    expect(r.sessions.reduce((n, s) => n + s.events.filter((e) => e.category === 'error').length, 0)).toBe(2);
  });
});

describe('adaptateur Aider · stockage, export et dossiers locaux', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(path.join(os.tmpdir(), 'agenttrail-aider-'));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('importe, complète un historique qui grandit et masque les secrets à l’export', () => {
    const store = new Store(openDatabase(':memory:'));
    const head = sample.slice(0, sample.indexOf('#### Crée un fichier'));
    store.importText({ fileName: '.aider.chat.history.md', text: head, source: 'upload' });
    const first = store.getSession('aider:aider-2026-03-01T10-00-00')!;
    const rec = store.importText({ fileName: '.aider.chat.history.md', text: sample, source: 'upload' });
    expect(rec.status).toBe('success');
    const s = store.getSession('aider:aider-2026-03-01T10-00-00')!;
    expect(s.eventsCount).toBeGreaterThan(first.eventsCount);
    expect(s).toMatchObject({ adapter: 'aider', commandsCount: 3, endedAt: null, tokens: null });
    expect(store.listEvents(s.id).map((e) => e.seq)).toEqual([...Array(s.eventsCount).keys()]);
    expect(store.importText({ fileName: 'x.md', text: sample, source: 'upload' }).status).toBe('duplicate');
    expect(JSON.stringify(store.listEvents(s.id))).toContain('Exemple-Fictif-2026');
    const bundle = sessionBundle(store, s.id)!;
    expect(JSON.stringify(bundle)).not.toContain('Exemple-Fictif-2026');
    expect(toMarkdown(bundle)).not.toContain('Exemple-Fictif-2026');
  });

  it('trouve les historiques sous le dossier configuré, sans liens ni dossiers cachés', async () => {
    const proj = path.join(root, 'clients', 'site');
    mkdirSync(path.join(proj, 'node_modules', 'pkg'), { recursive: true });
    mkdirSync(path.join(root, '.cache', 'x'), { recursive: true });
    mkdirSync(path.join(root, 'a', 'b', 'c', 'd', 'e', 'f'), { recursive: true });
    writeFileSync(path.join(proj, '.aider.chat.history.md'), sample);
    writeFileSync(path.join(proj, 'node_modules', 'pkg', '.aider.chat.history.md'), sample);
    writeFileSync(path.join(root, '.cache', 'x', '.aider.chat.history.md'), sample);
    writeFileSync(path.join(root, 'a', 'b', 'c', 'd', 'e', 'f', '.aider.chat.history.md'), sample);
    symlinkSync(proj, path.join(root, 'lien'));
    const found = await discoverAiderSessions(root, new Set());
    expect(found.map((f) => f.path)).toEqual([path.join(proj, '.aider.chat.history.md')]);
    expect(found[0]).toMatchObject({ agent: 'aider', project: proj, imported: false });
    const all = await discoverAiderSessions(root, new Set(aiderSessionIds(sample)));
    expect(all[0]!.imported).toBe(true);
    expect(await discoverAiderSessions(null, new Set())).toEqual([]);
  });

  it('importe depuis « Sessions locales » et refuse les autres fichiers du dossier', async () => {
    const store = new Store(openDatabase(':memory:'));
    const app = createApp(store);
    const local = (r: request.Test) => r.set('Host', '127.0.0.1');
    const proj = path.join(root, 'site');
    mkdirSync(proj);
    writeFileSync(path.join(proj, '.aider.chat.history.md'), sample);
    writeFileSync(path.join(proj, 'notes.md'), sample);
    writeFileSync(path.join(root, '.env'), 'SECRET=1');
    store.saveSettings({ claudeProjectsDir: path.join(root, 'vide'), codexSessionsDir: path.join(root, 'vide2'), aiderProjectsDir: root });
    const d = await local(request(app).get('/api/discover'));
    expect(d.body.sources.find((s: { agent: string }) => s.agent === 'aider')).toMatchObject({ available: true, directory: root });
    const f = d.body.files.filter((x: { agent: string }) => x.agent === 'aider');
    expect(f).toHaveLength(1);
    const evil = [path.join(proj, 'notes.md'), path.join(root, '.env'), path.join(proj, '..', '..', 'etc'), '/etc/passwd'];
    const bad = await local(request(app).post('/api/discover/import')).set('Origin', 'http://127.0.0.1').send({ paths: evil });
    expect(bad.body.map((r: { status: string }) => r.status)).toEqual(['failed', 'failed', 'failed', 'failed']);
    const ok = await local(request(app).post('/api/discover/import')).set('Origin', 'http://127.0.0.1').send({ paths: [f[0].path] });
    expect(ok.body[0]).toMatchObject({ status: 'success', sessionsCount: 2 });
    expect((await local(request(app).get('/api/discover'))).body.files.find((x: { agent: string }) => x.agent === 'aider').imported).toBe(true);
    store.saveSettings({ aiderProjectsDir: '' });
    const off = await local(request(app).get('/api/discover'));
    expect(off.body.sources.find((s: { agent: string }) => s.agent === 'aider')).toMatchObject({ available: false, directory: '' });
  });
});
