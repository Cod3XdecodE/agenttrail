import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { detectRmTargets } from '../../server/parsers/claude-code';
import { detectAdapter, parseHistory, ParseError } from '../../server/parsers';

const sample = readFileSync(new URL('../fixtures/claude-code-sample.jsonl', import.meta.url), 'utf8');

describe('parseur Claude Code', () => {
  const result = parseHistory(sample);
  const session = result.sessions[0]!;
  const byTool = (id: string) => session.events.find((e) => e.toolUseId === id && e.category !== 'success' && e.category !== 'error');

  it('détecte le format Claude Code', () => {
    expect(detectAdapter(sample)?.id).toBe('claude-code');
    expect(result.adapter).toBe('claude-code');
    expect(result.sessions).toHaveLength(1);
  });

  it('extrait les métadonnées de session', () => {
    expect(session.externalId).toBe('sess-0001');
    expect(session.title).toBe('Fonction de tri');
    expect(session.projectPath).toBe('/home/dev/projet');
    expect(session.gitBranch).toBe('main');
    expect(session.agentVersion).toBe('2.1.0');
    expect(session.model).toBe('claude-test-1');
    expect(session.startedAt).toBe('2026-03-01T10:00:00.000Z');
    expect(session.endedAt).toBe('2026-03-01T10:01:40.000Z');
  });

  it('additionne les jetons en comptant chaque message une seule fois', () => {
    // msg_1 apparaît sur 3 lignes avec le même usage : il ne compte qu'une fois.
    expect(session.tokens).toEqual({ input: 15, output: 27, cacheRead: 300, cacheWrite: 50, reasoning: null });
  });

  it('normalise chaque événement sans en inventer', () => {
    expect(session.events).toHaveLength(24);
    const cats = session.events.map((e) => e.category);
    expect(cats.filter((c) => c === 'user_message')).toHaveLength(1);
    expect(cats.filter((c) => c === 'assistant_message')).toHaveLength(3);
    expect(cats.filter((c) => c === 'command')).toHaveLength(4);
    expect(cats.filter((c) => c === 'error')).toHaveLength(3);
    expect(cats.filter((c) => c === 'tool_call')).toHaveLength(1);
    // Les blocs « thinking » ne sont pas importés.
    expect(JSON.stringify(session.events)).not.toContain('secret interne');
    // Les numéros d'ordre sont consécutifs.
    expect(session.events.map((e) => e.seq)).toEqual(session.events.map((_, i) => i));
  });

  it('génère des identifiants stables', () => {
    const again = parseHistory(sample).sessions[0]!;
    expect(again.events.map((e) => e.id)).toEqual(session.events.map((e) => e.id));
    expect(new Set(session.events.map((e) => e.id)).size).toBe(session.events.length);
  });

  it('associe les résultats de commandes, codes de sortie et durées', () => {
    const ls = session.commands.find((c) => c.command === 'ls src')!;
    expect(ls.isError).toBe(false);
    expect(ls.output).toBe('index.ts');
    expect(ls.exitCode).toBeNull(); // non communiqué : jamais inventé
    expect(ls.durationMs).toBe(2500);
    const test = session.commands.find((c) => c.command === 'npm test')!;
    expect(test.isError).toBe(true);
    expect(test.exitCode).toBe(1);
    const pending = session.commands.find((c) => c.command === 'sleep 100')!;
    expect(pending.isError).toBeNull();
    expect(byTool('toolu_pending')?.status).toBe('pending');
  });

  it('identifie les opérations sur les fichiers et leurs différences', () => {
    const files = session.files.map((f) => `${f.operation}:${f.path}`);
    expect(files).toEqual([
      'create:/home/dev/projet/src/tri.ts',
      'edit:/home/dev/projet/src/index.ts',
      'edit:/home/dev/projet/src/tri.ts',
      'delete:/home/dev/projet/tmp/cache.json',
    ]);
    const edit = session.files[1]!;
    expect(edit.diff).toEqual({ kind: 'patch', hunks: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ['-export {}', "+export { tri } from './tri'"] }] });
    expect(session.files[0]!.diff?.kind).toBe('content');
    expect(byTool('toolu_w2')?.category).toBe('file_edit');
    expect(session.files[3]!.source).toBe('command');
  });

  it('ignore les modifications de fichiers en échec', () => {
    expect(session.files.some((f) => f.path.endsWith('absent.ts'))).toBe(false);
    expect(byTool('toolu_e2')?.status).toBe('error');
  });

  it('classe les entrées système, méta et sous-agents', () => {
    expect(session.events.some((e) => e.category === 'error' && e.summary.includes('529'))).toBe(true);
    expect(session.events.some((e) => e.summary.startsWith('Commande slash : /clear'))).toBe(true);
    expect(session.events.some((e) => e.summary.startsWith('Message système'))).toBe(true);
    expect(session.events.find((e) => e.summary.includes('sous-agent'))?.isSidechain).toBe(true);
  });

  it('signale les lignes invalides sans interrompre l’import', () => {
    expect(result.stats.invalidLines).toBe(1);
    expect(result.warnings).toEqual([{ line: 14, message: 'Ligne JSON invalide, ignorée.' }]);
    expect(result.stats.ignoredEntries).toBeGreaterThan(0);
  });

  it('refuse les fichiers vides ou dans un format inconnu', () => {
    expect(() => parseHistory('')).toThrow(ParseError);
    expect(() => parseHistory('{"foo":1}\n{"bar":2}')).toThrow(/Format non reconnu/);
    expect(() => parseHistory('pas du json')).toThrow(ParseError);
  });

  it('regroupe plusieurs sessions présentes dans un même fichier', () => {
    const other = sample.replaceAll('sess-0001', 'sess-0002');
    const merged = parseHistory(`${sample}\n${other}`);
    expect(merged.sessions.map((s) => s.externalId).sort()).toEqual(['sess-0001', 'sess-0002']);
  });
});

describe('détection des suppressions « rm »', () => {
  it('ne reconnaît que les formes simples', () => {
    expect(detectRmTargets('rm a.txt b.txt')).toEqual(['a.txt', 'b.txt']);
    expect(detectRmTargets('rm -rf build')).toEqual(['build']);
    expect(detectRmTargets('rm *.log')).toEqual([]);
    expect(detectRmTargets('rm a && rm b')).toEqual([]);
    expect(detectRmTargets('rm "$X"')).toEqual([]);
    expect(detectRmTargets('git rm a')).toEqual([]);
  });
});
