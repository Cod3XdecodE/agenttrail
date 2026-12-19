/**
 * Adaptateur Aider : fichier `.aider.chat.history.md` (à la racine du dépôt Git du projet).
 *
 * Format relevé dans le code source d'Aider (v0.86, dépôt Aider-AI/aider) :
 *   - `aider/io.py` · `InputOutput.__init__` écrit `\n# aider chat started at AAAA-MM-JJ HH:MM:SS\n\n`
 *     à chaque démarrage (heure locale, sans fuseau) : un fichier contient donc plusieurs sessions ;
 *   - `user_input` : chaque ligne du message préfixée par `#### `, terminée par deux espaces
 *     (`<blank>` pour un message vide) ;
 *   - `ai_output` : réponse du modèle, en Markdown brut, sans préfixe ;
 *   - `tool_output` / `tool_error` / `tool_warning` / `confirm_ask` : `> texte` terminé par deux
 *     espaces. Un message sur plusieurs lignes n'a `> ` que sur sa première ligne et les deux
 *     espaces que sur la dernière (sauf erreurs et avertissements, écrits ligne par ligne) ;
 *   - `coders/base_coder.py` : annonces de démarrage (`Aider v…`, `Model:`/`Main model: … with …
 *     edit format`, `Git repo: …`), `Running <commande>` (commande proposée par le modèle et
 *     acceptée), `Applied edit to <chemin>`, `Creating empty file <chemin>`, rapport `Tokens: …` ;
 *   - `repo.py` : `Commit <hash> <message>` ; `commands.py` : `/run` (alias `!`) et `/test`.
 *
 * Ce que l'historique ne contient pas, et qu'AgentTrail n'invente donc pas : l'horodatage de
 * chaque événement (seul le démarrage est daté), le code de sortie et la sortie des commandes,
 * le chemin absolu du projet. Les jetons du rapport `Tokens:` sont arrondis (« 2.3k ») et parfois
 * estimés par Aider : ils restent affichés tels quels mais ne sont pas comptabilisés.
 */
import type { AgentAdapter, NormalizedCommand, NormalizedEvent, NormalizedFileActivity, NormalizedSession, ParseResult } from './types.js';
import type { EventCategory, EventStatus, FileDiff, FileOperation, ImportWarning } from '../../shared/types.js';
import { clip, oneLine, stableId } from './util.js';

const ADAPTER_ID = 'aider';
const START = /^# aider chat started at (\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)$/;

/** Messages d'erreur d'Aider reconnus (base_coder.py, repo.py). */
const ERROR_PREFIXES = [
  'The LLM did not conform to the edit format.',
  'Exception while updating files:',
  'Unable to commit:',
  'Unable to create ',
];

/**
 * Erreurs des fournisseurs de modèles : Aider écrit `str(exception)` de LiteLLM
 * (`litellm.<Nom>Error: …`), puis l'explication associée (descriptions d'aider/exceptions.py).
 */
const PROVIDER_ERROR = /^litellm\.\w+:/;
const PROVIDER_DESCRIPTIONS = new Set([
  'The API provider is not able to authenticate you. Check your API key.',
  "The API provider's servers are down or overloaded.",
  'The API provider has refused the request due to a safety policy about the content.',
  'The API provider was unable to fetch one or more images.',
  'Permission was denied. Check your API key and/or credentials.',
  'The API provider has rate limited you. Try again later or check your quotas.',
  'The API provider timed out without returning a response. They may be down or overloaded.',
  'You need to: pip install boto3',
  'Insufficient credits with the API provider. Please add credits.',
]);

/** Marqueurs des blocs SEARCH/REPLACE (coders/editblock_coder.py). */
const HEAD = /^<{5,9} SEARCH>?\s*$/;
const DIVIDER = /^={5,9}\s*$/;
const UPDATED = /^>{5,9} REPLACE\s*$/;

type Block = { kind: 'user'; text: string } | { kind: 'assistant'; text: string } | { kind: 'tool'; text: string };

/** Indique si le texte ressemble à un historique Aider (en-tête de session dans les 64 premiers Ko). */
export function looksLikeAider(text: string): boolean {
  return /^# aider chat started at \d{4}-\d\d-\d\d \d\d:\d\d:\d\d\r?$/m.test(text.slice(0, 65536));
}

/** L'en-tête est en heure locale sans fuseau : interprétée dans le fuseau de la machine. */
export function startTimestamp(date: string, time: string): string | null {
  const d = new Date(`${date}T${time}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Découpe le corps d'une session en blocs utilisateur, réponse du modèle et messages d'Aider. */
export function splitBlocks(lines: string[]): Block[] {
  const blocks: Block[] = [];
  let assistant: string[] = [];
  let user: string[] | null = null;
  const flushAssistant = () => {
    const text = assistant.join('\n').trim();
    if (text) blocks.push({ kind: 'assistant', text });
    assistant = [];
  };
  const flushUser = () => {
    if (user) blocks.push({ kind: 'user', text: user.join('\n') === '<blank>' ? '' : user.join('\n') });
    user = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const u = /^####(?: (.*))?$/.exec(line);
    if (u && line.endsWith('  ')) {
      flushAssistant();
      (user ??= []).push((u[1] ?? '').replace(/ {2}$/, ''));
      continue;
    }
    flushUser();
    if (line.startsWith('>') && !/^>{5,9} REPLACE/.test(line)) {
      const first = line.replace(/^> ?/, '');
      if (line.endsWith('  ')) {
        flushAssistant();
        blocks.push({ kind: 'tool', text: first.replace(/ {2}$/, '').trim() });
        continue;
      }
      // Message sur plusieurs lignes : la fin est la première ligne terminée par deux espaces,
      // avant toute ligne vide, tout message utilisateur ou tout nouvel en-tête.
      let end = -1;
      for (let j = i + 1; j < lines.length && j <= i + 200; j++) {
        const l = lines[j]!;
        if (!l.trim() || l.startsWith('#### ') || START.test(l)) break;
        if (l.endsWith('  ')) {
          end = j;
          break;
        }
      }
      if (end !== -1) {
        flushAssistant();
        const rest = lines.slice(i + 1, end + 1).map((l, k, a) => (k === a.length - 1 ? l.replace(/ {2}$/, '') : l));
        blocks.push({ kind: 'tool', text: [first, ...rest].join('\n').trim() });
        i = end;
        continue;
      }
    }
    assistant.push(line);
  }
  flushUser();
  flushAssistant();
  return blocks;
}

/** Nom de fichier d'un bloc SEARCH/REPLACE (logique de strip_filename d'Aider). */
function stripFilename(raw: string): string | null {
  let f = raw.trim();
  if (!f || f === '...') return null;
  if (f.startsWith('```')) {
    const c = f.slice(3);
    return c && (c.includes('.') || c.includes('/')) ? c : null;
  }
  f = f.replace(/:+$/, '').replace(/^#+/, '').trim().replace(/^`+|`+$/g, '').replace(/^\*+|\*+$/g, '');
  return f || null;
}

/** Blocs SEARCH/REPLACE d'une réponse du modèle, par fichier. */
export function editBlocks(text: string): Map<string, { oldText: string; newText: string }[]> {
  const out = new Map<string, { oldText: string; newText: string }[]>();
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (!HEAD.test(lines[i]!)) continue;
    let k = i - 1;
    while (k >= 0 && !lines[k]!.trim()) k--;
    if (k >= 0 && /^```\w*\s*$/.test(lines[k]!.trim())) k--;
    const file = k >= 0 ? stripFilename(lines[k]!) : null;
    const div = lines.findIndex((l, j) => j > i && DIVIDER.test(l));
    const upd = lines.findIndex((l, j) => j > div && UPDATED.test(l));
    if (!file || div === -1 || upd === -1) continue;
    const list = out.get(file) ?? [];
    list.push({ oldText: lines.slice(i + 1, div).join('\n'), newText: lines.slice(div + 1, upd).join('\n') });
    out.set(file, list);
    i = upd;
  }
  return out;
}

const ANSWERS: Record<string, string> = { y: 'oui', n: 'non', a: 'oui pour tout', s: 'non pour tout', d: 'ne plus demander' };

function buildSession(externalId: string, date: string, time: string, body: string[]): NormalizedSession {
  const startedAt = startTimestamp(date, time);
  const s: NormalizedSession = {
    externalId,
    adapter: ADAPTER_ID,
    title: null,
    projectPath: null,
    gitBranch: null,
    agentVersion: null,
    model: null,
    startedAt,
    endedAt: null,
    events: [],
    files: [],
    commands: [],
    tokens: null,
    tokenSources: {},
  };
  const blocks = splitBlocks(body);
  const firstUser = blocks.findIndex((b) => b.kind === 'user');
  const announcements = (firstUser === -1 ? blocks : blocks.slice(0, firstUser)).filter((b) => b.kind === 'tool').map((b) => b.text);
  for (const a of announcements) {
    const v = /^Aider v(\S+)/.exec(a);
    if (v) s.agentVersion = v[1]!;
    const m = /^(?:Main model|Model): (.+?) with \S+ edit format/.exec(a);
    if (m) s.model = m[1]!;
  }

  let seq = 0;
  const push = (category: EventCategory, summary: string, extra: { status?: EventStatus; toolName?: string | null; details?: Record<string, unknown>; timestamp?: string | null } = {}) => {
    const e: NormalizedEvent = {
      id: stableId(ADAPTER_ID, externalId, seq),
      seq: seq++,
      timestamp: extra.timestamp ?? null,
      category,
      toolName: extra.toolName ?? null,
      toolUseId: null,
      status: extra.status ?? null,
      summary,
      details: extra.details ?? null,
      isSidechain: false,
    };
    s.events.push(e);
    return e;
  };
  const command = (cmd: string, origin: 'utilisateur' | 'modèle', toolName: string) => {
    const e = push('command', cmd, { toolName, details: { command: cmd, origin } });
    const c: NormalizedCommand = { id: stableId(e.id, 'cmd'), eventId: e.id, toolUseId: null, command: cmd, description: null, timestamp: null, exitCode: null, isError: null, output: null, durationMs: null };
    s.commands.push(c);
  };
  const file = (category: EventCategory, op: FileOperation, path: string, summary: string, diff: FileDiff | null) => {
    const e = push(category, summary, { status: 'success', toolName: 'aider', details: { path } });
    const f: NormalizedFileActivity = { id: stableId(e.id, 'file'), eventId: e.id, path, operation: op, timestamp: null, source: 'tool', diff };
    s.files.push(f);
  };

  push('other', 'Session Aider démarrée', { timestamp: startedAt, details: { announcements } });
  let lastEdits = new Map<string, { oldText: string; newText: string }[]>();
  blocks.forEach((b, i) => {
    if (b.kind === 'tool' && firstUser !== -1 && i < firstUser) return; // annonces : dans l'événement de démarrage
    if (firstUser === -1 && b.kind === 'tool') return;
    if (b.kind === 'user') {
      const run = /^(?:\/run\s+|!)([\s\S]+)$/.exec(b.text) ?? /^\/test\s+([\s\S]+)$/.exec(b.text);
      if (run) return command(run[1]!.trim(), 'utilisateur', b.text.startsWith('/test') ? '/test' : b.text.startsWith('!') ? '!' : '/run');
      if (b.text.startsWith('/')) return void push('other', `Commande Aider : ${oneLine(b.text, 160)}`, { details: { text: clip(b.text) } });
      s.title ??= b.text.trim() ? oneLine(b.text, 120) : null;
      return void push('user_message', b.text.trim() ? oneLine(b.text) : '(message vide)', { details: { text: clip(b.text) } });
    }
    if (b.kind === 'assistant') {
      lastEdits = editBlocks(b.text);
      return void push('assistant_message', oneLine(b.text), { details: { text: clip(b.text) } });
    }
    const t = b.text;
    let m: RegExpExecArray | null;
    if ((m = /^Running ([\s\S]+)$/.exec(t))) return command(m[1]!.trim(), 'modèle', 'shell');
    if ((m = /^Applied edit to (.+)$/.exec(t))) {
      const path = m[1]!.trim();
      const blocks = lastEdits.get(path);
      // Un seul bloc : différence exacte. Bloc SEARCH vide : Aider écrit le contenu tel quel.
      const one = blocks?.length === 1 ? blocks[0]! : null;
      const diff: FileDiff | null = !one ? null : one.oldText === '' ? { kind: 'content', content: one.newText } : { kind: 'replace', ...one };
      return file('file_edit', 'edit', path, `Modification de ${path}`, diff);
    }
    if ((m = /^Creating empty file (.+)$/.exec(t))) {
      const path = m[1]!.trim();
      return file('file_create', 'create', path, `Création de ${path}`, null);
    }
    if ((m = /^Commit ([0-9a-f]{7,40}) ([\s\S]*)$/.exec(t))) {
      return void push('other', `Commit ${m[1]} · ${oneLine(m[2]!, 140)}`, { status: 'success', toolName: 'git', details: { commit: m[1], message: m[2] } });
    }
    if (PROVIDER_DESCRIPTIONS.has(t)) {
      // Explication d'une erreur du fournisseur : rattachée à l'erreur qui la précède.
      const prev = s.events[s.events.length - 1];
      if (prev?.category === 'error' && prev.details && !('description' in prev.details)) {
        prev.details.description = t;
        prev.summary = t;
        return;
      }
      return void push('error', t, { status: 'error', details: { text: t } });
    }
    if (PROVIDER_ERROR.test(t) || ERROR_PREFIXES.some((p) => t.startsWith(p))) return void push('error', oneLine(t), { status: 'error', details: { text: clip(t) } });
    if ((m = /^([\s\S]*?) \(Y\)es\/\(N\)o[^\]]*\]: ?(.*)$/.exec(t))) {
      const answer = m[2]!.trim().toLowerCase();
      return void push('other', `${oneLine(m[1]!, 140)} → ${ANSWERS[answer[0] ?? ''] ?? (answer || 'réponse par défaut')}`, { details: { question: m[1], answer: m[2] } });
    }
    if (t.startsWith('Tokens: ')) return void push('other', oneLine(t), { details: { text: t, note: 'Valeurs arrondies par Aider, non comptabilisées.' } });
    push('other', oneLine(t), { details: { text: clip(t) } });
  });
  return s;
}

export const aiderAdapter: AgentAdapter = {
  id: ADAPTER_ID,
  label: 'Aider',
  detect: () => false,
  detectText: looksLikeAider,
  parse(text: string): ParseResult {
    const lines = text.split(/\r?\n/);
    const sessions: NormalizedSession[] = [];
    const warnings: ImportWarning[] = [];
    let current: { id: string; date: string; time: string; body: string[] } | null = null;
    let orphans = 0;
    // Identifiant = heure de démarrage (seule donnée stable d'une session qui grandit). Deux
    // démarrages à la même seconde dans un fichier sont numérotés dans l'ordre du fichier.
    const seen = new Map<string, number>();
    const close = () => current && sessions.push(buildSession(current.id, current.date, current.time, current.body));
    for (const line of lines) {
      const m = START.exec(line);
      if (m) {
        close();
        const base = `aider-${m[1]}T${m[2]!.replace(/:/g, '-')}`;
        const n = (seen.get(base) ?? 0) + 1;
        seen.set(base, n);
        current = { id: n > 1 ? `${base}-${n}` : base, date: m[1]!, time: m[2]!, body: [] };
        continue;
      }
      if (current) current.body.push(line);
      else if (line.trim()) orphans++;
    }
    close();
    if (orphans) warnings.push({ line: null, message: `${orphans} ligne(s) avant le premier en-tête « # aider chat started at » ignorée(s).` });
    const parsed = sessions.reduce((n, s) => n + s.events.length, 0);
    return {
      adapter: ADAPTER_ID,
      sessions,
      warnings,
      stats: { lines: lines.length, parsedEntries: parsed, ignoredEntries: orphans, invalidLines: 0 },
    };
  },
};
