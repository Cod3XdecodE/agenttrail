/**
 * Adaptateur Claude Code.
 *
 * Claude Code enregistre chaque session dans `~/.claude/projects/<projet>/<sessionId>.jsonl`.
 * Chaque ligne est un objet JSON. Les champs exploités ici ont été relevés sur de vrais
 * fichiers produits par Claude Code :
 *
 * - `type` : `user`, `assistant`, `system`, `summary`, `ai-title`, `custom-title`, ainsi que
 *   de nombreux types internes (`file-history-snapshot`, `api-request`…) que nous ignorons.
 * - `sessionId`, `uuid`, `parentUuid`, `timestamp`, `cwd`, `gitBranch`, `version`, `isSidechain`.
 * - `message` : message au format de l'API Messages (`role`, `content`, `model`…).
 *   `content` est une chaîne ou un tableau de blocs `text`, `thinking`, `tool_use`,
 *   `tool_result`, `image`.
 * - `toolUseResult` (entrées `user` contenant un `tool_result`) : résultat structuré de
 *   l'outil. Pour Bash : `stdout`, `stderr`, `interrupted`. Pour Write/Edit : `filePath`,
 *   `type` (`create`/`update`), `content`, `structuredPatch`.
 *
 * Sous-agents : Claude Code écrit leur transcription dans
 * `<projet>/<sessionId>/subagents/agent-<agentId>.jsonl`. Ces lignes portent le `sessionId` de la
 * session parente, `isSidechain: true` et `agentId` : elles se rattachent donc d'elles-mêmes à la
 * session parente. Le premier message « user » d'un sous-agent est la consigne envoyée par
 * l'agent principal, pas un message de l'utilisateur. Côté parent, le résultat de l'outil `Agent`
 * contient le même `agentId` (`toolUseResult.agentId`).
 *
 * Tout champ absent est laissé vide : aucune valeur n'est inventée.
 */
import { z } from 'zod';
import type { AgentAdapter, NormalizedCommand, NormalizedEvent, NormalizedFileActivity, NormalizedSession, ParseResult } from './types.js';
import type { DiffHunk, EventCategory, FileDiff, ImportWarning } from '../../shared/types.js';
import { clip, firstLine, isRecord, normalizeTimestamp, oneLine, stableId, str } from './util.js';

const ADAPTER_ID = 'claude-code';

const entrySchema = z
  .object({
    type: z.string(),
    sessionId: z.string().optional(),
    uuid: z.string().optional(),
    timestamp: z.union([z.string(), z.number()]).optional(),
  })
  .passthrough();

type Entry = z.infer<typeof entrySchema> & Record<string, unknown>;

const CONVERSATION_TYPES = new Set(['user', 'assistant', 'system', 'summary']);
const FILE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);

interface PendingToolUse {
  name: string;
  eventIndex: number;
  timestamp: string | null;
  commandIndex: number | null;
  fileIndexes: number[];
}

interface SessionState {
  session: NormalizedSession;
  seq: number;
  toolUses: Map<string, PendingToolUse>;
  uuids: Set<string>;
  firstUserText: string | null;
  aiTitle: string | null;
  customTitle: string | null;
  summaryTitle: string | null;
  failedFileIndexes: Set<number>;
  /** `usage` par identifiant de message : Claude Code le répète sur chaque ligne d'une même réponse. */
  usageByMessage: Map<string, { source: string; input: number; output: number; cacheRead: number; cacheWrite: number }>;
}

function newState(sessionId: string): SessionState {
  return {
    session: {
      externalId: sessionId,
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
    toolUses: new Map(),
    uuids: new Set(),
    firstUserText: null,
    aiTitle: null,
    customTitle: null,
    summaryTitle: null,
    failedFileIndexes: new Set(),
    usageByMessage: new Map(),
  };
}

const tokenCount = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);

function blockText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((b) => (isRecord(b) && b.type === 'text' && typeof b.text === 'string' ? b.text : ''))
      .filter(Boolean)
      .join('\n');
  }
  return '';
}

/** Argument le plus parlant d'un appel d'outil générique, pour le résumé. */
function toolHint(input: Record<string, unknown>): string | null {
  for (const key of ['file_path', 'notebook_path', 'path', 'pattern', 'url', 'query', 'description', 'prompt', 'skill']) {
    const v = str(input[key]);
    if (v) return oneLine(v, 120);
  }
  return null;
}

function parseHunks(value: unknown): DiffHunk[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const hunks: DiffHunk[] = [];
  for (const h of value) {
    if (!isRecord(h) || !Array.isArray(h.lines)) return null;
    hunks.push({
      oldStart: Number(h.oldStart) || 0,
      oldLines: Number(h.oldLines) || 0,
      newStart: Number(h.newStart) || 0,
      newLines: Number(h.newLines) || 0,
      lines: h.lines.filter((l): l is string => typeof l === 'string').map((l) => clip(l, 4000)),
    });
  }
  return hunks;
}

/**
 * Suppression de fichiers déduite d'une commande `rm` simple (sans redirection,
 * substitution, joker ni enchaînement). Les autres formes ne sont pas interprétées.
 */
export function detectRmTargets(command: string): string[] {
  const trimmed = command.trim();
  if (/[;&|<>$`*?(){}\[\]"'\\\n]/.test(trimmed)) return [];
  const tokens = trimmed.split(/\s+/);
  if (tokens[0] !== 'rm') return [];
  const targets = tokens.slice(1).filter((t) => !t.startsWith('-'));
  return targets;
}

function resolvePath(p: string, cwd: string | null): string {
  if (p.startsWith('/') || !cwd) return p;
  return `${cwd.replace(/\/$/, '')}/${p.replace(/^\.\//, '')}`;
}

export const claudeCodeAdapter: AgentAdapter = {
  id: ADAPTER_ID,
  label: 'Claude Code',

  detect(sample) {
    return sample.some(
      (e) =>
        isRecord(e) &&
        typeof e.type === 'string' &&
        CONVERSATION_TYPES.has(e.type) &&
        (typeof e.sessionId === 'string' || e.type === 'summary'),
    );
  },

  parse(text) {
    const warnings: ImportWarning[] = [];
    const states = new Map<string, SessionState>();
    const summaries: { leafUuid: string | null; summary: string }[] = [];
    const stats = { lines: 0, parsedEntries: 0, ignoredEntries: 0, invalidLines: 0 };

    const lines = text.split(/\r?\n/);
    lines.forEach((raw, index) => {
      const lineNo = index + 1;
      if (!raw.trim()) return;
      stats.lines++;

      let json: unknown;
      try {
        json = JSON.parse(raw);
      } catch {
        stats.invalidLines++;
        if (warnings.length < 200) warnings.push({ line: lineNo, message: 'Ligne JSON invalide, ignorée.' });
        return;
      }
      const result = entrySchema.safeParse(json);
      if (!result.success) {
        stats.invalidLines++;
        if (warnings.length < 200) warnings.push({ line: lineNo, message: 'Entrée sans champ « type », ignorée.' });
        return;
      }
      const entry = result.data as Entry;

      if (entry.type === 'summary') {
        const summary = str(entry.summary);
        if (summary) summaries.push({ leafUuid: str(entry.leafUuid), summary });
        stats.parsedEntries++;
        return;
      }

      const sessionId = entry.sessionId;
      if (!sessionId) {
        stats.ignoredEntries++;
        return;
      }
      let state = states.get(sessionId);
      if (!state) {
        state = newState(sessionId);
        states.set(sessionId, state);
      }

      if (entry.type === 'ai-title') {
        state.aiTitle = str(entry.aiTitle) ?? state.aiTitle;
        stats.parsedEntries++;
        return;
      }
      if (entry.type === 'custom-title') {
        state.customTitle = str(entry.customTitle) ?? state.customTitle;
        stats.parsedEntries++;
        return;
      }
      if (entry.type !== 'user' && entry.type !== 'assistant' && entry.type !== 'system') {
        stats.ignoredEntries++;
        return;
      }

      stats.parsedEntries++;
      handleConversationEntry(state, entry, lineNo);
    });

    // Rattacher les résumés (ancien format) à la session qui contient leur `leafUuid`.
    for (const { leafUuid, summary } of summaries) {
      const target =
        [...states.values()].find((s) => leafUuid && s.uuids.has(leafUuid)) ??
        (states.size === 1 ? [...states.values()][0] : undefined);
      if (target && !target.summaryTitle) target.summaryTitle = summary;
    }

    const sessions: NormalizedSession[] = [];
    for (const state of states.values()) {
      const s = state.session;
      if (s.events.length === 0) continue;
      s.title = state.customTitle ?? state.aiTitle ?? state.summaryTitle ?? (state.firstUserText ? oneLine(state.firstUserText, 80) : null);
      s.files = s.files.filter((_, i) => !state.failedFileIndexes.has(i));
      if (state.usageByMessage.size > 0) {
        const tot = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: null };
        for (const u of state.usageByMessage.values()) {
          const src = (s.tokenSources[u.source] ??= { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: null });
          for (const k of ['input', 'output', 'cacheRead', 'cacheWrite'] as const) {
            src[k] += u[k];
            tot[k] += u[k];
          }
        }
        s.tokens = tot;
      }
      const stamps = s.events.map((e) => e.timestamp).filter((t): t is string => t !== null).sort();
      s.startedAt = stamps[0] ?? null;
      s.endedAt = stamps[stamps.length - 1] ?? null;
      sessions.push(s);
    }

    if (sessions.length === 0 && stats.lines > 0) {
      warnings.push({ line: null, message: 'Aucun événement de conversation exploitable trouvé dans ce fichier.' });
    }

    return { adapter: ADAPTER_ID, sessions, warnings, stats } satisfies ParseResult;
  },
};

function handleConversationEntry(state: SessionState, entry: Entry, lineNo: number) {
  const s = state.session;
  const uuid = str(entry.uuid) ?? `ligne-${lineNo}`;
  state.uuids.add(uuid);
  const timestamp = normalizeTimestamp(entry.timestamp);
  const isSidechain = entry.isSidechain === true;
  const agentId = isSidechain ? str(entry.agentId) : null;

  s.projectPath ??= str(entry.cwd);
  s.gitBranch = str(entry.gitBranch) ?? s.gitBranch;
  s.agentVersion = str(entry.version) ?? s.agentVersion;

  const push = (
    blockIndex: number,
    category: EventCategory,
    summary: string,
    extra: Partial<Omit<NormalizedEvent, 'id' | 'seq' | 'category' | 'summary'>> = {},
  ): number => {
    s.events.push({
      id: stableId(ADAPTER_ID, s.externalId, uuid, blockIndex),
      seq: state.seq++,
      timestamp,
      category,
      toolName: null,
      toolUseId: null,
      status: null,
      details: null,
      isSidechain,
      ...extra,
      ...(agentId ? { details: { ...(extra.details ?? {}), agentId } } : {}),
      summary: summary || '(vide)',
    });
    return s.events.length - 1;
  };

  if (entry.type === 'system') {
    const content = str(entry.content) ?? '';
    const subtype = str(entry.subtype) ?? '';
    const level = str(entry.level) ?? '';
    if (level === 'error' || /error/i.test(subtype)) {
      push(0, 'error', content ? firstLine(content) : `Erreur système (${subtype || 'inconnue'})`, {
        status: 'error',
        details: { subtype, level, content: clip(content) },
      });
    } else if (subtype === 'compact_boundary') {
      push(0, 'other', 'Contexte de conversation compacté', { details: { subtype } });
    } else if (level === 'warning' && content) {
      push(0, 'other', `Avertissement : ${firstLine(content)}`, { details: { subtype, level, content: clip(content) } });
    }
    // Les autres entrées système (durée de tour, etc.) sont informatives et ignorées.
    return;
  }

  const message = isRecord(entry.message) ? entry.message : null;
  if (!message) return;
  const content = message.content;
  const isMeta = entry.isMeta === true;

  if (entry.type === 'assistant') {
    const model = str(message.model);
    if (model && model !== '<synthetic>') s.model = model;
    const usage = isRecord(message.usage) ? message.usage : null;
    const messageId = str(message.id);
    if (usage && messageId && model !== '<synthetic>') {
      state.usageByMessage.set(messageId, {
        source: agentId ?? 'main',
        input: tokenCount(usage.input_tokens),
        output: tokenCount(usage.output_tokens),
        cacheRead: tokenCount(usage.cache_read_input_tokens),
        cacheWrite: tokenCount(usage.cache_creation_input_tokens),
      });
    }

    if (entry.isApiErrorMessage === true) {
      const t = blockText(content);
      push(0, 'error', t ? firstLine(t) : "Erreur de l'API", { status: 'error', details: { text: clip(t) } });
      return;
    }

    const blocks = Array.isArray(content) ? content : [{ type: 'text', text: blockText(content) }];
    blocks.forEach((block, i) => {
      if (!isRecord(block)) return;
      if (block.type === 'text') {
        const t = typeof block.text === 'string' ? block.text : '';
        if (!t.trim()) return;
        push(i, 'assistant_message', oneLine(t), { details: { text: clip(t) } });
      } else if (block.type === 'tool_use') {
        handleToolUse(state, block, i, push, timestamp);
      }
      // Les blocs « thinking » ne sont pas importés (raisonnement interne, souvent chiffré).
    });
    return;
  }

  // entry.type === 'user'
  if (typeof content === 'string') {
    handleUserText(state, content, isMeta, 0, push, isSidechain);
    return;
  }
  if (!Array.isArray(content)) return;
  content.forEach((block, i) => {
    if (!isRecord(block)) return;
    if (block.type === 'text' && typeof block.text === 'string') {
      handleUserText(state, block.text, isMeta, i, push, isSidechain);
    } else if (block.type === 'image') {
      push(i, 'other', 'Image jointe au message');
    } else if (block.type === 'tool_result') {
      handleToolResult(state, entry, block, i, push, timestamp);
    }
  });
}

type PushFn = (
  blockIndex: number,
  category: EventCategory,
  summary: string,
  extra?: Partial<Omit<NormalizedEvent, 'id' | 'seq' | 'category' | 'summary'>>,
) => number;

function handleUserText(state: SessionState, text: string, isMeta: boolean, i: number, push: PushFn, isSidechain = false) {
  if (!text.trim()) return;
  if (isSidechain && !isMeta) {
    // Dans une transcription de sous-agent, le « user » est l'agent principal qui délègue.
    push(i, 'other', `Consigne transmise au sous-agent : ${oneLine(text, 140)}`, { details: { text: clip(text) } });
    return;
  }
  const slash = /<command-name>([^<]*)<\/command-name>/.exec(text);
  if (slash) {
    push(i, 'other', `Commande slash : ${oneLine(slash[1] ?? '', 80)}`, { details: { text: clip(text) } });
    return;
  }
  if (/^<local-command-(stdout|stderr)>/.test(text.trim())) {
    push(i, 'other', 'Sortie de commande locale', { details: { text: clip(text) } });
    return;
  }
  if (/^\[Request interrupted by user/.test(text.trim())) {
    push(i, 'other', "Requête interrompue par l'utilisateur", { status: 'error' });
    return;
  }
  if (isMeta) {
    push(i, 'other', `Message système : ${oneLine(text, 120)}`, { details: { text: clip(text) } });
    return;
  }
  state.firstUserText ??= text;
  push(i, 'user_message', oneLine(text), { details: { text: clip(text) } });
}

function handleToolUse(
  state: SessionState,
  block: Record<string, unknown>,
  i: number,
  push: PushFn,
  timestamp: string | null,
) {
  const s = state.session;
  const name = str(block.name) ?? 'outil';
  const toolUseId = str(block.id);
  const input = isRecord(block.input) ? block.input : {};
  const pending: PendingToolUse = { name, eventIndex: -1, timestamp, commandIndex: null, fileIndexes: [] };

  if (name === 'Bash') {
    const command = str(input.command) ?? '';
    const description = str(input.description);
    pending.eventIndex = push(i, 'command', firstLine(command, 200) || 'Commande', {
      toolName: name,
      toolUseId,
      status: 'pending',
      details: { command: clip(command), description, input: clipInput(input) },
    });
    const eventId = s.events[pending.eventIndex]!.id;
    s.commands.push({
      id: stableId('cmd', eventId),
      eventId,
      toolUseId,
      command: clip(command, 10_000),
      description,
      timestamp,
      exitCode: null,
      isError: null,
      output: null,
      durationMs: null,
    } satisfies NormalizedCommand);
    pending.commandIndex = s.commands.length - 1;
  } else if (FILE_TOOLS.has(name)) {
    const path = str(input.file_path) ?? str(input.notebook_path) ?? '(chemin inconnu)';
    const operation = name === 'Write' ? 'create' : 'edit';
    let diff: FileDiff | null = null;
    if (name === 'Write' && typeof input.content === 'string') {
      diff = { kind: 'content', content: clip(input.content, 50_000) };
    } else if (name === 'Edit' && typeof input.old_string === 'string' && typeof input.new_string === 'string') {
      diff = { kind: 'replace', oldText: clip(input.old_string, 20_000), newText: clip(input.new_string, 20_000) };
    }
    const label = operation === 'create' ? 'Écriture' : 'Modification';
    pending.eventIndex = push(i, operation === 'create' ? 'file_create' : 'file_edit', `${label} de ${path}`, {
      toolName: name,
      toolUseId,
      status: 'pending',
      details: { path, input: clipInput(input) },
    });
    const eventId = s.events[pending.eventIndex]!.id;
    s.files.push({
      id: stableId('file', eventId, path),
      eventId,
      path,
      operation,
      timestamp,
      source: 'tool',
      diff,
    } satisfies NormalizedFileActivity);
    pending.fileIndexes.push(s.files.length - 1);
  } else {
    const hint = toolHint(input);
    pending.eventIndex = push(i, 'tool_call', hint ? `${name} · ${hint}` : name, {
      toolName: name,
      toolUseId,
      status: 'pending',
      details: { input: clipInput(input) },
    });
  }
  if (toolUseId) state.toolUses.set(toolUseId, pending);
}

function clipInput(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    out[k] = typeof v === 'string' ? clip(v, 10_000) : v;
  }
  return out;
}

function handleToolResult(
  state: SessionState,
  entry: Entry,
  block: Record<string, unknown>,
  i: number,
  push: PushFn,
  timestamp: string | null,
) {
  const s = state.session;
  const toolUseId = str(block.tool_use_id);
  const pending = toolUseId ? state.toolUses.get(toolUseId) : undefined;
  const name = pending?.name ?? 'Outil';
  const isError = block.is_error === true;
  const text = blockText(block.content);
  const tur = entry.toolUseResult;
  const turObj = isRecord(tur) ? tur : null;

  if (pending) {
    const toolEvent = s.events[pending.eventIndex];
    if (toolEvent) toolEvent.status = isError ? 'error' : 'success';
    // Appel qui a lancé un sous-agent : on garde son identifiant pour relier les deux.
    const launched = turObj ? str(turObj.agentId) : null;
    if (toolEvent && launched) {
      toolEvent.details = { ...(toolEvent.details ?? {}), launchedAgentId: launched };
      toolEvent.summary = `Sous-agent lancé · ${oneLine(str(turObj?.description) ?? toolEvent.summary, 120)}`;
    }

    if (pending.commandIndex !== null) {
      const cmd = s.commands[pending.commandIndex]!;
      cmd.isError = isError;
      const stdout = turObj ? str(turObj.stdout) : null;
      const stderr = turObj ? str(turObj.stderr) : null;
      const combined = [stdout, stderr].filter(Boolean).join('\n');
      cmd.output = clip(combined || text, 20_000) || null;
      const exit = /^Exit code (\d+)/.exec(text.trim());
      if (exit) cmd.exitCode = Number(exit[1]);
      if (pending.timestamp && timestamp) {
        const d = Date.parse(timestamp) - Date.parse(pending.timestamp);
        if (Number.isFinite(d) && d >= 0) cmd.durationMs = d;
      }
      if (!isError) {
        const cwd = s.projectPath;
        for (const target of detectRmTargets(cmd.command)) {
          const eventId = cmd.eventId;
          const path = resolvePath(target, cwd);
          s.files.push({
            id: stableId('file', eventId, path),
            eventId,
            path,
            operation: 'delete',
            timestamp: cmd.timestamp,
            source: 'command',
            diff: null,
          });
        }
      }
    }

    for (const idx of pending.fileIndexes) {
      if (isError) {
        state.failedFileIndexes.add(idx);
        continue;
      }
      const file = s.files[idx]!;
      if (turObj) {
        if (turObj.type === 'update' && file.operation === 'create') {
          file.operation = 'edit';
          if (toolEvent) {
            toolEvent.category = 'file_edit';
            toolEvent.summary = `Réécriture de ${file.path}`;
          }
        }
        const hunks = parseHunks(turObj.structuredPatch);
        if (hunks) file.diff = { kind: 'patch', hunks };
      }
    }
  }

  const summary = isError ? `${name} : ${firstLine(text) || 'échec'}` : `${name} terminé`;
  push(i, isError ? 'error' : 'success', summary, {
    toolName: name,
    toolUseId,
    status: isError ? 'error' : 'success',
    details: { output: clip(text, 20_000), interrupted: turObj?.interrupted === true || undefined },
  });
}
