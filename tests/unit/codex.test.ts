import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { commandFromArgv, injectedContextLabel, parseApplyPatch, parseExecOutput } from '../../server/parsers/codex';
import { detectAdapter, parseHistory } from '../../server/parsers';
import { codexThreadIdFromFileName } from '../../server/services/discovery';

const sample = readFileSync(new URL('../fixtures/codex-sample.jsonl', import.meta.url), 'utf8');
const claudeSample = readFileSync(new URL('../fixtures/claude-code-sample.jsonl', import.meta.url), 'utf8');

describe('parseur Codex CLI', () => {
  const result = parseHistory(sample);
  const session = result.sessions[0]!;
  const call = (id: string) => session.events.find((e) => e.toolUseId === id)!;

  it('détecte le format Codex sans confondre avec Claude Code', () => {
    expect(detectAdapter(sample)?.id).toBe('codex');
    expect(detectAdapter(claudeSample)?.id).toBe('claude-code');
    expect(result.adapter).toBe('codex');
    expect(result.sessions).toHaveLength(1);
  });

  it('extrait les métadonnées de session_meta et turn_context', () => {
    expect(session.externalId).toBe('0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b');
    expect(session.projectPath).toBe('/home/dev/projet');
    expect(session.gitBranch).toBe('feature/tri');
    expect(session.agentVersion).toBe('0.99.0');
    expect(session.model).toBe('gpt-5-codex');
    expect(session.title).toMatch(/^Ajoute une fonction de tri rapide/);
  });

  it('normalise les événements sans en inventer', () => {
    expect(session.events).toHaveLength(25);
    const cats = session.events.map((e) => e.category);
    expect(cats.filter((c) => c === 'user_message')).toHaveLength(1);
    expect(cats.filter((c) => c === 'assistant_message')).toHaveLength(2);
    expect(cats.filter((c) => c === 'command')).toHaveLength(5);
    expect(cats.filter((c) => c === 'error')).toHaveLength(3);
    expect(session.events.map((e) => e.seq)).toEqual(session.events.map((_, i) => i));
    expect(new Set(session.events.map((e) => e.id)).size).toBe(session.events.length);
    // Messages developer, raisonnement et doublons event_msg ne sont pas importés.
    const all = JSON.stringify(session.events);
    expect(all).not.toContain('permissions instructions');
    expect(all).not.toContain('Réflexion');
    expect(result.stats).toEqual({ lines: 34, parsedEntries: 33, ignoredEntries: 4, invalidLines: 1 });
    expect(result.warnings).toEqual([{ line: 29, message: 'Ligne JSON invalide, ignorée.' }]);
  });

  it('classe le contexte injecté par Codex à part des messages utilisateur', () => {
    const others = session.events.filter((e) => e.summary.startsWith('Contexte injecté'));
    expect(others.map((e) => e.summary)).toEqual([
      'Contexte injecté par Codex : instructions AGENTS.md',
      'Contexte injecté par Codex : environment_context',
    ]);
  });

  it('lit codes de sortie, durées et sorties des trois formats de résultat', () => {
    const byCmd = Object.fromEntries(session.commands.map((c) => [c.command, c]));
    expect(byCmd['ls -la']).toMatchObject({ exitCode: 0, isError: false, durationMs: 12, output: 'total 8\nsrc\n' });
    expect(byCmd['npm test']).toMatchObject({ exitCode: 1, isError: true, durationMs: 2500, output: '1 test en échec' });
    expect(byCmd['cat absent.txt']).toMatchObject({ exitCode: 1, isError: true, durationMs: 100 });
    expect(byCmd['git status']).toMatchObject({ exitCode: 0, isError: false, durationMs: 200 });
    // Commande encore en cours : aucun code de sortie inventé.
    expect(byCmd['npm run dev']).toMatchObject({ exitCode: null, isError: null });
    expect(call('call_8').status).toBe('pending');
    expect(call('call_1').status).toBe('success');
    expect(call('call_2').status).toBe('error');
  });

  it('transforme apply_patch en activités de fichiers', () => {
    expect(session.files.map((f) => [f.operation, f.path])).toEqual([
      ['create', '/home/dev/projet/src/tri.js'],
      ['edit', '/home/dev/projet/src/index.js'],
      ['delete', '/home/dev/projet/src/old.js'],
    ]);
    expect(session.files[0]!.diff).toEqual({ kind: 'content', content: 'export function tri(t) {\n  return [...t].sort((a, b) => a - b);\n}' });
    expect(session.files[1]!.diff).toMatchObject({ kind: 'replace', newText: "import { a } from './a.js';\nimport { tri } from './tri.js';" });
    // Le correctif refusé (patch_apply_end success=false) ne compte pas comme modification.
    expect(session.files.some((f) => f.path.endsWith('absent.js'))).toBe(false);
    expect(call('call_4').status).toBe('success');
    expect(call('call_5').status).toBe('error');
  });

  it('reprend le dernier vrai total de jetons, selon la règle de Codex pour le cache', () => {
    // input_tokens 1000 dont 400 en cache ; le total synthétique final (fenêtre pleine) est ignoré.
    expect(session.tokens).toEqual({ input: 600, output: 300, cacheRead: 400, cacheWrite: 0, reasoning: 120 });
    const noTokens = sample.split('\n').filter((l) => !l.includes('"token_count"')).join('\n');
    expect(parseHistory(noTokens, 'codex').sessions[0]!.tokens).toBeNull();
  });

  it('laisse inconnu le statut des outils dont Codex ne donne pas le résultat', () => {
    expect(call('call_6').status).toBeNull();
    expect(session.events.find((e) => e.toolName === 'web_search')?.summary).toBe('Recherche web · tri rapide javascript');
  });

  it('donne des identifiants stables et calcule un identifiant si session_meta manque', () => {
    expect(parseHistory(sample).sessions[0]!.events.map((e) => e.id)).toEqual(session.events.map((e) => e.id));
    const noMeta = sample.split('\n').slice(1).join('\n');
    const r = parseHistory(noMeta, 'codex');
    expect(r.sessions[0]!.externalId).toMatch(/^sans-identifiant-[0-9a-f]{16}$/);
    expect(r.warnings.some((w) => /session_meta/.test(w.message))).toBe(true);
  });
});

describe('utilitaires Codex', () => {
  it('reconnaît les en-têtes de sortie documentés et rien d’autre', () => {
    expect(parseExecOutput('Exit code: 2\nWall time: 1.5 seconds\nTotal output lines: 9\nOutput:\nx')).toEqual({ exitCode: 2, durationMs: 1500, output: 'x', running: false });
    expect(parseExecOutput('texte libre\nOutput:\nx')).toEqual({ exitCode: null, durationMs: null, output: 'texte libre\nOutput:\nx', running: false });
    expect(parseExecOutput('{"output":"a","metadata":{"exit_code":0,"duration_seconds":0.3}}')).toMatchObject({ exitCode: 0, durationMs: 300, output: 'a' });
  });

  it('affiche bash -lc comme le script lui-même', () => {
    expect(commandFromArgv(['bash', '-lc', 'npm test && ls'])).toBe('npm test && ls');
    expect(commandFromArgv(['git', 'commit', '-m', 'un message'])).toBe("git commit -m 'un message'");
    expect(commandFromArgv('pas un tableau')).toBeNull();
  });

  it('ne prend pour du contexte injecté que les textes balisés de bout en bout', () => {
    expect(injectedContextLabel('<user_shell_command>ls</user_shell_command>')).toBe('user_shell_command');
    expect(injectedContextLabel('<b>gras</b> puis du texte')).toBeNull();
    expect(injectedContextLabel('Corrige le bug')).toBeNull();
  });

  it('gère le déplacement de fichier dans un correctif', () => {
    const files = parseApplyPatch('*** Begin Patch\n*** Update File: a.js\n*** Move to: b.js\n@@\n-1\n+2\n*** End Patch');
    expect(files).toEqual([{ path: 'a.js', operation: 'edit', moveTo: 'b.js', diff: { kind: 'replace', oldText: '1', newText: '2' } }]);
  });
});

describe('noms de fichiers Codex', () => {
  it('extrait l’identifiant de session selon la règle de Codex', () => {
    const id = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
    expect(codexThreadIdFromFileName(`rollout-2026-03-02T10-00-00-${id}.jsonl`)).toBe(id);
    expect(codexThreadIdFromFileName(`rollout-2026-03-02T10-00-00-${id}_0199a1b2-ffff-7e5f-8a9b-0c1d2e3f4a5b.jsonl.zst`)).toBe(id);
    expect(codexThreadIdFromFileName('rollout-mauvais-nom.jsonl')).toBeNull();
  });
});
