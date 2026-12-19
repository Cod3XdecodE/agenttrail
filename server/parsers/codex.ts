/**
 * Adaptateur Codex CLI.
 *
 * Codex enregistre chaque session (« rollout ») dans
 * `~/.codex/sessions/AAAA/MM/JJ/rollout-<horodatage>-<id>.jsonl`. Le format ci-dessous a été
 * relevé dans le code source officiel de Codex (dépôt openai/codex : crates `history`,
 * `protocol` et `rollout`) :
 *
 * - Chaque ligne : `{ "timestamp", "ordinal"?, "type", "payload" }`.
 * - `type` : `session_meta`, `turn_context`, `response_item`, `event_msg`, `compacted`, et
 *   d'autres types internes que nous ignorons.
 * - `session_meta.payload` : `id`, `timestamp`, `cwd`, `cli_version`, `originator`,
 *   `git` (`branch`, `commit_hash`, `repository_url`).
 * - `turn_context.payload` : `cwd`, `model`.
 * - `response_item.payload` (historique vu par le modèle), selon `payload.type` :
 *   - `message` : `role` (`user`, `assistant`, `developer`), `content` = blocs
 *     `input_text` / `output_text` avec `text`.
 *   - `function_call` : `name`, `arguments` (chaîne JSON), `call_id`.
 *   - `custom_tool_call` : `name`, `input` (texte libre, ex. le correctif `apply_patch`), `call_id`.
 *   - `local_shell_call` : `call_id`, `status`, `action.command` (tableau).
 *   - `function_call_output` / `custom_tool_call_output` : `call_id`, `output` = texte ou
 *     tableau de blocs `input_text`.
 *   - `web_search_call` : `action.query`. `reasoning` : raisonnement, non importé.
 * - `event_msg.payload` : `patch_apply_end` (`call_id`, `success`, `changes`),
 *   `exec_command_end` (`call_id`, `exit_code`, `aggregated_output`), `turn_aborted`, `error`.
 *   Selon la version de Codex, ces événements ne sont pas toujours enregistrés.
 *
 * Code de sortie et durée des commandes : Codex les écrit en tête du résultat renvoyé au
 * modèle, sous l'une de ces formes (toutes relevées dans le code source) :
 *   - `Exit code: N` / `Wall time: X seconds` / `Output:` (outils `shell`, `shell_command`) ;
 *   - `Wall time: X seconds` / `Process exited with code N` / `Output:` (`exec_command`) ;
 *   - JSON `{"output": "...", "metadata": {"exit_code": N, "duration_seconds": X}}` (anciennes versions).
 *
 * Tout champ absent est laissé vide : aucune valeur n'est inventée. En particulier, le
 * résultat d'un outil autre qu'une commande ne dit pas s'il a réussi : son statut reste inconnu.
 */
import type { AgentAdapter, NormalizedCommand, NormalizedEvent, NormalizedFileActivity, NormalizedSession, ParseResult } from './types.js';
import type { EventCategory, FileDiff, FileOperation, ImportWarning } from '../../shared/types.js';
import { clip, firstLine, isRecord, normalizeTimestamp, oneLine, sha256, stableId, str } from './util.js';

const ADAPTER_ID = 'codex';

const ROLLOUT_TYPES = new Set(['session_meta', 'turn_context', 'response_item', 'event_msg', 'compacted']);
/** Outils shell de Codex et champ qui porte la commande. */
const SHELL_TOOLS = new Set(['exec_command', 'shell', 'shell_command']);

interface PendingCall {
  name: string;
  eventIndex: number;
  timestamp: string | null;
  commandIndex: number | null;
  fileIndexes: number[];
}

interface State {
  session: NormalizedSession;
  seq: number;
  calls: Map<string, PendingCall>;
  firstUserText: string | null;
  failedFileIndexes: Set<number>;
  sawMeta: boolean;
}

type PushFn = (
  key: string | number,
  category: EventCategory,
  summary: string,
  extra?: Partial<Omit<NormalizedEvent, 'id' | 'seq' | 'category' | 'summary'>>,
) => number;

/** Texte des blocs `input_text` / `output_text` (ou d'une chaîne). */
function contentText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((b) => (isRecord(b) && (b.type === 'input_text' || b.type === 'output_text' || b.type === 'text') && typeof b.text === 'string' ? b.text : ''))
    .filter(Boolean)
    .join('\n');
}

/**
 * Contexte injecté automatiquement par Codex dans un message « user » (instructions
 * AGENTS.md, contexte d'environnement…). Codex le reconnaît lui-même à ses marqueurs :
 * une balise `<nom_en_snake_case>` ouvrante et fermante, ou l'en-tête « # AGENTS.md instructions ».
 */
export function injectedContextLabel(text: string): string | null {
  const t = text.trim();
  if (t.startsWith('# AGENTS.md instructions')) return 'instructions AGENTS.md';
  const m = /^<([a-z][a-z0-9_]*)(?:\s[^>]*)?>/.exec(t);
  if (m && t.endsWith(`</${m[1]}>`)) return m[1]!;
  return null;
}

/** Commande lisible : `bash -lc "<script>"` est affiché comme le script lui-même. */
export function commandFromArgv(argv: unknown): string | null {
  if (!Array.isArray(argv) || argv.length === 0 || !argv.every((a) => typeof a === 'string')) return null;
  const parts = argv as string[];
  if (parts.length === 3 && /(^|\/)(ba|z|da)?sh$/.test(parts[0]!) && /^-l?c$/.test(parts[1]!)) return parts[2]!;
  return parts.map((p) => (/^[\w@%+=:,./-]+$/.test(p) ? p : `'${p.replace(/'/g, `'\\''`)}'`)).join(' ');
}

export interface ParsedExecOutput {
  exitCode: number | null;
  durationMs: number | null;
  output: string;
  running: boolean;
}

/** Lit l'en-tête que Codex place devant la sortie d'une commande (formats documentés plus haut). */
export function parseExecOutput(text: string): ParsedExecOutput {
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) {
    try {
      const j: unknown = JSON.parse(trimmed);
      if (isRecord(j) && typeof j.output === 'string' && isRecord(j.metadata)) {
        const code = j.metadata.exit_code;
        const secs = j.metadata.duration_seconds;
        return {
          exitCode: typeof code === 'number' && Number.isInteger(code) ? code : null,
          durationMs: typeof secs === 'number' && secs >= 0 ? Math.round(secs * 1000) : null,
          output: j.output,
          running: false,
        };
      }
    } catch {
      /* pas du JSON : format texte */
    }
  }
  const lines = text.split('\n');
  const outputAt = lines.findIndex((l) => l === 'Output:');
  if (outputAt === -1 || outputAt > 8) return { exitCode: null, durationMs: null, output: text, running: false };
  let exitCode: number | null = null;
  let durationMs: number | null = null;
  let running = false;
  let recognised = false;
  for (const l of lines.slice(0, outputAt)) {
    let m: RegExpExecArray | null;
    if ((m = /^Exit code: (-?\d+)$/.exec(l)) || (m = /^Process exited with code (-?\d+)$/.exec(l))) {
      exitCode = Number(m[1]);
      recognised = true;
    } else if ((m = /^Wall time: ([\d.]+) seconds$/.exec(l))) {
      durationMs = Math.round(Number(m[1]) * 1000);
      recognised = true;
    } else if (/^Process running with session ID /.test(l)) {
      running = true;
      recognised = true;
    }
  }
  if (!recognised) return { exitCode: null, durationMs: null, output: text, running: false };
  return { exitCode, durationMs, output: lines.slice(outputAt + 1).join('\n'), running };
}

export interface PatchFile {
  path: string;
  operation: FileOperation;
  moveTo: string | null;
  diff: FileDiff | null;
}

/**
 * Découpe un correctif `apply_patch` selon la grammaire officielle de Codex
 * (`*** Begin Patch`, `*** Add File:`, `*** Delete File:`, `*** Update File:`, `*** Move to:`).
 * Codex n'enregistre pas de numéros de ligne : la différence est donc présentée comme
 * « texte avant / texte après » (lignes de contexte comprises), sans numérotation.
 */
export function parseApplyPatch(patch: string): PatchFile[] {
  const files: PatchFile[] = [];
  let current: (PatchFile & { lines: string[] }) | null = null;
  const flush = () => {
    if (!current) return;
    const { lines, ...file } = current;
    if (file.operation === 'create') {
      file.diff = { kind: 'content', content: clip(lines.map((l) => l.slice(1)).join('\n'), 50_000) };
    } else if (file.operation === 'edit') {
      const body = lines.filter((l) => !l.startsWith('@@') && l !== '*** End of File');
      const oldText = body.filter((l) => !l.startsWith('+')).map((l) => l.slice(1));
      const newText = body.filter((l) => !l.startsWith('-')).map((l) => l.slice(1));
      file.diff = body.length ? { kind: 'replace', oldText: clip(oldText.join('\n'), 20_000), newText: clip(newText.join('\n'), 20_000) } : null;
    }
    files.push(file);
    current = null;
  };
  for (const line of patch.split(/\r?\n/)) {
    let m: RegExpExecArray | null;
    if (line === '*** Begin Patch' || line === '*** End Patch') {
      flush();
    } else if ((m = /^\*\*\* Add File: (.+)$/.exec(line))) {
      flush();
      current = { path: m[1]!, operation: 'create', moveTo: null, diff: null, lines: [] };
    } else if ((m = /^\*\*\* Delete File: (.+)$/.exec(line))) {
      flush();
      current = { path: m[1]!, operation: 'delete', moveTo: null, diff: null, lines: [] };
    } else if ((m = /^\*\*\* Update File: (.+)$/.exec(line))) {
      flush();
      current = { path: m[1]!, operation: 'edit', moveTo: null, diff: null, lines: [] };
    } else if (current && (m = /^\*\*\* Move to: (.+)$/.exec(line))) {
      current.moveTo = m[1]!;
    } else if (current && current.operation !== 'delete') {
      if (/^[ +\-]/.test(line) || line.startsWith('@@') || line === '*** End of File') current.lines.push(line);
    }
  }
  flush();
  return files;
}

function resolvePath(p: string, cwd: string | null): string {
  if (p.startsWith('/') || !cwd) return p;
  return `${cwd.replace(/\/$/, '')}/${p.replace(/^\.\//, '')}`;
}

function parseArguments(raw: unknown): Record<string, unknown> | null {
  if (isRecord(raw)) return raw;
  if (typeof raw !== 'string') return null;
  try {
    const v: unknown = JSON.parse(raw);
    return isRecord(v) ? v : null;
  } catch {
    return null;
  }
}

function clipInput(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) out[k] = typeof v === 'string' ? clip(v, 10_000) : v;
  return out;
}

function toolHint(input: Record<string, unknown>): string | null {
  for (const key of ['path', 'file_path', 'query', 'url', 'pattern', 'description', 'prompt']) {
    const v = str(input[key]);
    if (v) return oneLine(v, 120);
  }
  return null;
}

export const codexAdapter: AgentAdapter = {
  id: ADAPTER_ID,
  label: 'Codex CLI',

  detect(sample) {
    return sample.some(
      (e) => isRecord(e) && typeof e.type === 'string' && ROLLOUT_TYPES.has(e.type) && isRecord(e.payload) && typeof e.timestamp === 'string',
    );
  },

  parse(text) {
    const warnings: ImportWarning[] = [];
    const stats = { lines: 0, parsedEntries: 0, ignoredEntries: 0, invalidLines: 0 };
    const state: State = {
      session: {
        externalId: '',
        adapter: ADAPTER_ID,
        title: null,
        projectPath: null,
        gitBranch: null,
        agentVersion: null,
        model: null,
        startedAt: null,
        endedAt: null,
        events: [],
        files: [],
        commands: [],
        tokens: null,
        tokenSources: {},
      },
      seq: 0,
      calls: new Map(),
      firstUserText: null,
      failedFileIndexes: new Set(),
      sawMeta: false,
    };
    const s = state.session;
    let firstLineHash: string | null = null;

    text.split(/\r?\n/).forEach((raw, index) => {
      const lineNo = index + 1;
      if (!raw.trim()) return;
      stats.lines++;
      firstLineHash ??= sha256(raw);

      let json: unknown;
      try {
        json = JSON.parse(raw);
      } catch {
        stats.invalidLines++;
        if (warnings.length < 200) warnings.push({ line: lineNo, message: 'Ligne JSON invalide, ignorée.' });
        return;
      }
      if (!isRecord(json) || typeof json.type !== 'string' || !isRecord(json.payload)) {
        stats.invalidLines++;
        if (warnings.length < 200) warnings.push({ line: lineNo, message: 'Entrée sans champs « type » et « payload », ignorée.' });
        return;
      }
      const timestamp = normalizeTimestamp(json.timestamp);
      const payload = json.payload;
      const lineKey = typeof json.ordinal === 'number' ? `o${json.ordinal}` : `l${lineNo}`;

      const push: PushFn = (key, category, summary, extra = {}) => {
        s.events.push({
          id: stableId(ADAPTER_ID, '', lineKey, key),
          seq: state.seq++,
          timestamp,
          category,
          toolName: null,
          toolUseId: null,
          status: null,
          details: null,
          isSidechain: false,
          ...extra,
          summary: summary || '(vide)',
        });
        return s.events.length - 1;
      };

      switch (json.type) {
        case 'session_meta': {
          stats.parsedEntries++;
          // Une session reprise ou dérivée peut recopier d'autres métadonnées : seule la première compte.
          if (state.sawMeta) return;
          state.sawMeta = true;
          s.externalId = str(payload.id) ?? '';
          s.projectPath = str(payload.cwd);
          s.agentVersion = str(payload.cli_version);
          if (isRecord(payload.git)) s.gitBranch = str(payload.git.branch);
          return;
        }
        case 'turn_context': {
          stats.parsedEntries++;
          s.model = str(payload.model) ?? s.model;
          s.projectPath ??= str(payload.cwd);
          return;
        }
        case 'compacted': {
          stats.parsedEntries++;
          push(0, 'other', 'Contexte de conversation compacté');
          return;
        }
        case 'response_item':
          stats.parsedEntries++;
          if (!handleResponseItem(state, payload, push, timestamp)) stats.ignoredEntries++;
          return;
        case 'event_msg':
          stats.parsedEntries++;
          if (!handleEventMsg(state, payload, push)) stats.ignoredEntries++;
          return;
        default:
          stats.ignoredEntries++;
      }
    });

    if (!s.externalId) {
      s.externalId = `sans-identifiant-${(firstLineHash ?? sha256(text)).slice(0, 16)}`;
      warnings.push({ line: null, message: 'Aucune ligne « session_meta » : identifiant de session calculé à partir du contenu du fichier.' });
    }
    // Les identifiants d'événements dépendent de la session : on les finalise maintenant.
    const idMap = new Map<string, string>();
    for (const e of s.events) {
      const id = stableId(ADAPTER_ID, s.externalId, e.id);
      idMap.set(e.id, id);
      e.id = id;
    }
    for (const c of s.commands) {
      c.eventId = idMap.get(c.eventId) ?? c.eventId;
      c.id = stableId('cmd', c.eventId);
    }
    for (const f of s.files) {
      f.eventId = idMap.get(f.eventId) ?? f.eventId;
      f.id = stableId('file', f.eventId, f.path, f.operation);
    }

    s.files = s.files.filter((_, i) => !state.failedFileIndexes.has(i));
    s.title = state.firstUserText ? oneLine(state.firstUserText, 80) : null;
    const stamps = s.events.map((e) => e.timestamp).filter((t): t is string => t !== null).sort();
    s.startedAt = stamps[0] ?? null;
    s.endedAt = stamps[stamps.length - 1] ?? null;

    if (s.tokens) s.tokenSources = { main: s.tokens };
    const sessions = s.events.length ? [s] : [];
    if (sessions.length === 0 && stats.lines > 0) {
      warnings.push({ line: null, message: 'Aucun événement de conversation exploitable trouvé dans ce fichier.' });
    }
    return { adapter: ADAPTER_ID, sessions, warnings, stats } satisfies ParseResult;
  },
};

/** Retourne `false` si l'élément est ignoré. */
function handleResponseItem(state: State, p: Record<string, unknown>, push: PushFn, timestamp: string | null): boolean {
  switch (p.type) {
    case 'message': {
      const role = str(p.role);
      const content = Array.isArray(p.content) ? p.content : [];
      if (role === 'assistant') {
        const t = contentText(content);
        if (!t.trim()) return false;
        push(0, 'assistant_message', oneLine(t), { details: { text: clip(t), phase: str(p.phase) ?? undefined } });
        return true;
      }
      if (role === 'user') {
        let any = false;
        content.forEach((b, i) => {
          if (!isRecord(b)) return;
          if (b.type === 'input_image') {
            push(i, 'other', 'Image jointe au message');
            any = true;
            return;
          }
          const t = typeof b.text === 'string' ? b.text : '';
          if (!t.trim()) return;
          any = true;
          const ctx = injectedContextLabel(t);
          if (ctx) {
            push(i, 'other', `Contexte injecté par Codex : ${ctx}`, { details: { text: clip(t) } });
          } else {
            state.firstUserText ??= t;
            push(i, 'user_message', oneLine(t), { details: { text: clip(t) } });
          }
        });
        return any;
      }
      // Messages « developer » / « system » : instructions internes, non importées.
      return false;
    }
    case 'function_call':
    case 'custom_tool_call':
    case 'local_shell_call':
      handleCall(state, p, push, timestamp);
      return true;
    case 'function_call_output':
    case 'custom_tool_call_output':
      handleOutput(state, p, push, timestamp);
      return true;
    case 'web_search_call': {
      const action = isRecord(p.action) ? p.action : {};
      const query = str(action.query);
      push(0, 'tool_call', query ? `Recherche web · ${oneLine(query, 120)}` : 'Recherche web', {
        toolName: 'web_search',
        status: p.status === 'completed' ? 'success' : null,
        details: { action },
      });
      return true;
    }
    case 'compaction':
    case 'compaction_summary':
    case 'context_compaction':
      push(0, 'other', 'Contexte de conversation compacté');
      return true;
    default:
      // `reasoning` (raisonnement, souvent chiffré) et types internes : non importés.
      return false;
  }
}

function handleCall(state: State, p: Record<string, unknown>, push: PushFn, timestamp: string | null) {
  const s = state.session;
  const isLocalShell = p.type === 'local_shell_call';
  const name = isLocalShell ? 'local_shell' : (str(p.name) ?? 'outil');
  const callId = str(p.call_id) ?? str(p.id);
  const pending: PendingCall = { name, eventIndex: -1, timestamp, commandIndex: null, fileIndexes: [] };

  let command: string | null = null;
  let workdir: string | null = null;
  let input: Record<string, unknown> = {};
  let patchText: string | null = null;

  if (isLocalShell) {
    const action = isRecord(p.action) ? p.action : {};
    command = commandFromArgv(action.command);
    workdir = str(action.working_directory);
    input = clipInput(action);
  } else if (p.type === 'custom_tool_call') {
    const raw = typeof p.input === 'string' ? p.input : '';
    input = { input: clip(raw, 10_000) };
    if (name === 'apply_patch') patchText = raw;
  } else {
    const args = parseArguments(p.arguments);
    input = args ? clipInput(args) : { arguments: clip(String(p.arguments ?? ''), 10_000) };
    if (args && SHELL_TOOLS.has(name)) {
      command = str(args.cmd) ?? (typeof args.command === 'string' ? args.command : commandFromArgv(args.command));
      workdir = str(args.workdir);
    } else if (args && name === 'apply_patch') {
      patchText = str(args.input) ?? str(args.patch);
    }
  }

  if (command !== null) {
    pending.eventIndex = push(0, 'command', firstLine(command, 200) || 'Commande', {
      toolName: name,
      toolUseId: callId,
      status: 'pending',
      details: { command: clip(command), workdir, input },
    });
    const eventId = s.events[pending.eventIndex]!.id;
    s.commands.push({
      id: '',
      eventId,
      toolUseId: callId,
      command: clip(command, 10_000),
      description: str(input.justification),
      timestamp,
      exitCode: null,
      isError: null,
      output: null,
      durationMs: null,
    } satisfies NormalizedCommand);
    pending.commandIndex = s.commands.length - 1;
  } else if (patchText !== null) {
    const changes = parseApplyPatch(patchText);
    const cwd = s.projectPath;
    const label =
      changes.length === 1
        ? `${{ create: 'Création', edit: 'Modification', delete: 'Suppression' }[changes[0]!.operation]} de ${changes[0]!.path}`
        : `Correctif sur ${changes.length} fichier${changes.length > 1 ? 's' : ''}`;
    const category: EventCategory =
      changes.length === 1 ? ({ create: 'file_create', edit: 'file_edit', delete: 'file_delete' } as const)[changes[0]!.operation] : 'file_edit';
    pending.eventIndex = push(0, category, label, {
      toolName: name,
      toolUseId: callId,
      status: 'pending',
      details: { paths: changes.map((c) => c.path), input },
    });
    const eventId = s.events[pending.eventIndex]!.id;
    for (const c of changes) {
      s.files.push({
        id: '',
        eventId,
        path: resolvePath(c.moveTo ?? c.path, cwd),
        operation: c.operation,
        timestamp,
        source: 'tool',
        diff: c.diff,
      } satisfies NormalizedFileActivity);
      pending.fileIndexes.push(s.files.length - 1);
    }
  } else {
    const hint = toolHint(input);
    pending.eventIndex = push(0, 'tool_call', hint ? `${name} · ${hint}` : name, {
      toolName: name,
      toolUseId: callId,
      status: 'pending',
      details: { input },
    });
  }
  if (callId) state.calls.set(callId, pending);
}

function handleOutput(state: State, p: Record<string, unknown>, push: PushFn, timestamp: string | null) {
  const s = state.session;
  const callId = str(p.call_id);
  const pending = callId ? state.calls.get(callId) : undefined;
  const name = pending?.name ?? str(p.name) ?? 'Outil';
  const text = contentText(p.output);

  if (pending?.commandIndex != null) {
    const cmd = s.commands[pending.commandIndex]!;
    const parsed = parseExecOutput(text);
    cmd.output = clip(parsed.output, 20_000) || null;
    if (parsed.exitCode !== null) {
      cmd.exitCode = parsed.exitCode;
      cmd.isError = parsed.exitCode !== 0;
    }
    if (parsed.durationMs !== null) cmd.durationMs = parsed.durationMs;
    else if (pending.timestamp && timestamp) {
      const d = Date.parse(timestamp) - Date.parse(pending.timestamp);
      if (Number.isFinite(d) && d >= 0) cmd.durationMs = d;
    }
    const ev = s.events[pending.eventIndex];
    if (parsed.running) {
      push(0, 'other', `${name} : commande toujours en cours`, { toolName: name, toolUseId: callId, details: { output: clip(text, 20_000) } });
      return;
    }
    const status = cmd.isError === null ? null : cmd.isError ? 'error' : 'success';
    if (ev) ev.status = status;
    const summary =
      cmd.isError === true ? `${name} : code de sortie ${cmd.exitCode}` : cmd.isError === false ? `${name} terminé` : `Résultat de ${name}`;
    push(0, cmd.isError === true ? 'error' : cmd.isError === false ? 'success' : 'other', summary, {
      toolName: name,
      toolUseId: callId,
      status,
      details: { output: clip(text, 20_000), exitCode: cmd.exitCode },
    });
    return;
  }

  // Le résultat d'un autre outil ne précise pas s'il a réussi : statut inconnu,
  // sauf si un événement `patch_apply_end` l'a déjà renseigné.
  const toolEvent = pending ? s.events[pending.eventIndex] : undefined;
  if (toolEvent && toolEvent.status === 'pending') toolEvent.status = null;
  push(0, 'other', `Résultat de ${name}`, {
    toolName: name,
    toolUseId: callId,
    details: { output: clip(text, 20_000) },
  });
}

/** Retourne `false` si l'événement est ignoré. */
function handleEventMsg(state: State, p: Record<string, unknown>, push: PushFn): boolean {
  const s = state.session;
  switch (p.type) {
    case 'patch_apply_end': {
      const callId = str(p.call_id);
      const pending = callId ? state.calls.get(callId) : undefined;
      const success = p.success === true;
      if (pending) {
        const ev = s.events[pending.eventIndex];
        if (ev) ev.status = success ? 'success' : 'error';
        if (!success) pending.fileIndexes.forEach((i) => state.failedFileIndexes.add(i));
      }
      if (!success) {
        const stderr = str(p.stderr) ?? '';
        push(0, 'error', `apply_patch : ${firstLine(stderr) || 'échec'}`, {
          toolName: 'apply_patch',
          toolUseId: callId,
          status: 'error',
          details: { stdout: clip(String(p.stdout ?? '')), stderr: clip(stderr) },
        });
      }
      return true;
    }
    case 'exec_command_end': {
      const callId = str(p.call_id);
      const pending = callId ? state.calls.get(callId) : undefined;
      if (!pending || pending.commandIndex == null) return false;
      const cmd = s.commands[pending.commandIndex]!;
      if (typeof p.exit_code === 'number' && Number.isInteger(p.exit_code)) {
        cmd.exitCode = p.exit_code;
        cmd.isError = p.exit_code !== 0;
        const ev = s.events[pending.eventIndex];
        if (ev) ev.status = cmd.isError ? 'error' : 'success';
      }
      if (!cmd.output && typeof p.aggregated_output === 'string') cmd.output = clip(p.aggregated_output, 20_000) || null;
      return true;
    }
    case 'token_count': {
      // Total cumulé de la session, tel que Codex le tient (`info.total_token_usage`).
      // Codex peut écrire un total synthétique quand la fenêtre de contexte est pleine
      // (seul `total_tokens` est renseigné) : il est ignoré, le dernier vrai total est gardé.
      const info = isRecord(p.info) ? p.info : null;
      const total = info && isRecord(info.total_token_usage) ? info.total_token_usage : null;
      if (!total) return false;
      const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
      const input = n(total.input_tokens);
      const output = n(total.output_tokens);
      if (input === 0 && output === 0) return false;
      const cached = n(total.cached_input_tokens);
      s.tokens = {
        // Règle de Codex (`non_cached_input`) : entrée hors cache = input_tokens − cached_input_tokens.
        input: Math.max(0, input - cached),
        output,
        cacheRead: cached,
        cacheWrite: n(total.cache_write_input_tokens),
        reasoning: n(total.reasoning_output_tokens),
      };
      return true;
    }
    case 'turn_aborted': {
      const reason = str(p.reason);
      push(0, 'other', reason === 'interrupted' ? "Tour interrompu par l'utilisateur" : `Tour interrompu${reason ? ` (${reason})` : ''}`, {
        status: 'error',
        details: { reason },
      });
      return true;
    }
    case 'error': {
      const message = str(p.message) ?? '';
      push(0, 'error', message ? firstLine(message) : 'Erreur Codex', { status: 'error', details: { message: clip(message) } });
      return true;
    }
    default:
      // Les messages `user_message` / `agent_message` doublonnent `response_item` : ignorés.
      return false;
  }
}
