import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { AppDatabase } from '../db/client.js';
import * as t from '../db/schema.js';
import { ParseError, parseHistory } from '../parsers/index.js';
import type { NormalizedSession } from '../parsers/types.js';
import { sha256 } from '../parsers/util.js';
import type {
  AnalyticsStats,
  AppSettings,
  CommandRecord,
  EventCategory,
  EventRecord,
  FileActivityRecord,
  FileDiff,
  FileOperation,
  FileSummary,
  ImportRecord,
  ImportWarning,
  OverviewStats,
  Period,
  SearchResults,
  SessionSummary,
} from '../../shared/types.js';

type Row = Record<string, unknown>;

const nowIso = () => new Date().toISOString();

function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string') return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

/** Échappe les caractères spéciaux de LIKE. */
function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/**
 * Requête FTS5 (tokeniseur trigram) cherchant le texte tel quel, comme fragment.
 * Le trigram exige au moins 3 caractères : en dessous, `null` et l'appelant utilise LIKE.
 * Le texte est passé comme une phrase entre guillemets : aucun opérateur FTS5 n'est interprété.
 */
export function ftsPhrase(q: string, column?: string): string | null {
  if ([...q].length < 3) return null;
  const phrase = `"${q.replace(/"/g, '""')}"`;
  return column ? `${column} : ${phrase}` : phrase;
}

export function periodCutoff(period: Period, now = new Date()): string | null {
  const hours = { '24h': 24, '7d': 24 * 7, '30d': 24 * 30, all: null }[period];
  return hours === null ? null : new Date(now.getTime() - hours * 3600_000).toISOString();
}

export function sessionLabel(row: { title?: unknown; external_id?: unknown; id?: unknown }): string {
  const title = typeof row.title === 'string' && row.title ? row.title : null;
  if (title) return title.length > 48 ? `${title.slice(0, 47)}…` : title;
  return `Session ${String(row.external_id ?? row.id ?? '').slice(0, 8)}`;
}

export const DEFAULT_SETTINGS: AppSettings = {
  claudeProjectsDir: '',
  codexSessionsDir: '',
  aiderProjectsDir: '',
  maxImportMb: 50,
  watchEnabled: false,
};

export class Store {
  constructor(private readonly db: AppDatabase) {}

  private get raw() {
    return this.db.$client;
  }

  // ───────────────────────── Importation ─────────────────────────

  importText(input: { fileName: string; text: string; source: ImportRecord['source']; isDemo?: boolean }): ImportRecord {
    const fileHash = sha256(input.text);
    const id = randomUUID();
    const createdAt = nowIso();

    const previous = this.db
      .select()
      .from(t.imports)
      .where(and(eq(t.imports.fileHash, fileHash), sql`${t.imports.status} in ('success','partial')`))
      .get();
    if (previous) {
      const record: ImportRecord = {
        id,
        fileName: input.fileName,
        source: input.source,
        adapter: previous.adapter,
        status: 'duplicate',
        sessionsCount: previous.sessionsCount,
        eventsCount: previous.eventsCount,
        newEventsCount: 0,
        warnings: [{ line: null, message: `Ce fichier a déjà été importé le ${new Date(previous.createdAt).toLocaleString('fr-FR')}.` }],
        error: null,
        createdAt,
      };
      this.insertImportRow(record, fileHash);
      return record;
    }

    let parsed;
    try {
      parsed = parseHistory(input.text);
    } catch (err) {
      const message = err instanceof ParseError ? err.message : "Erreur inattendue pendant l'analyse du fichier.";
      const record: ImportRecord = {
        id,
        fileName: input.fileName,
        source: input.source,
        adapter: null,
        status: 'failed',
        sessionsCount: 0,
        eventsCount: 0,
        newEventsCount: 0,
        warnings: [],
        error: message,
        createdAt,
      };
      this.insertImportRow(record, fileHash);
      if (!(err instanceof ParseError)) console.error(err);
      return record;
    }

    const warnings: ImportWarning[] = parsed.warnings;
    const eventsCount = parsed.sessions.reduce((n, s) => n + s.events.length, 0);
    const status: ImportRecord['status'] =
      parsed.sessions.length === 0 ? 'failed' : parsed.stats.invalidLines > 0 ? 'partial' : 'success';
    const record: ImportRecord = {
      id,
      fileName: input.fileName,
      source: input.source,
      adapter: parsed.adapter,
      status,
      sessionsCount: parsed.sessions.length,
      eventsCount,
      newEventsCount: 0,
      warnings,
      error: parsed.sessions.length === 0 ? 'Aucune session exploitable dans ce fichier.' : null,
      createdAt,
    };

    this.raw.transaction(() => {
      this.insertImportRow(record, fileHash);
      for (const session of parsed.sessions) {
        record.newEventsCount += this.saveSession(session, id, input.isDemo ?? false);
      }
      this.db
        .update(t.imports)
        .set({ newEventsCount: record.newEventsCount })
        .where(eq(t.imports.id, id))
        .run();
    })();

    return record;
  }

  private insertImportRow(r: ImportRecord, fileHash: string) {
    this.db
      .insert(t.imports)
      .values({
        id: r.id,
        fileName: r.fileName,
        fileHash,
        source: r.source,
        adapter: r.adapter,
        status: r.status,
        sessionsCount: r.sessionsCount,
        eventsCount: r.eventsCount,
        newEventsCount: r.newEventsCount,
        warningsJson: JSON.stringify(r.warnings),
        error: r.error,
        createdAt: r.createdAt,
      })
      .run();
  }

  /** Enregistre une session ; renvoie le nombre de nouveaux événements. */
  private saveSession(s: NormalizedSession, importId: string, isDemo: boolean): number {
    const sessionId = `${s.adapter}:${s.externalId}`;
    const now = nowIso();
    this.db
      .insert(t.sessions)
      .values({
        id: sessionId,
        externalId: s.externalId,
        adapter: s.adapter,
        title: s.title,
        projectPath: s.projectPath,
        gitBranch: s.gitBranch,
        agentVersion: s.agentVersion,
        model: s.model,
        startedAt: s.startedAt,
        endedAt: s.endedAt,
        isDemo,
        lastImportId: importId,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: t.sessions.id,
        set: {
          title: sql`coalesce(excluded.title, ${t.sessions.title})`,
          projectPath: sql`coalesce(excluded.project_path, ${t.sessions.projectPath})`,
          gitBranch: sql`coalesce(excluded.git_branch, ${t.sessions.gitBranch})`,
          agentVersion: sql`coalesce(excluded.agent_version, ${t.sessions.agentVersion})`,
          model: sql`coalesce(excluded.model, ${t.sessions.model})`,
          lastImportId: importId,
          updatedAt: now,
        },
      })
      .run();

    const before = this.raw.prepare('select count(*) as n from events where session_id = ?').get(sessionId) as { n: number };

    let lastStamp: string | null = null;
    for (const e of [...s.events].sort((a, b) => a.seq - b.seq)) {
      lastStamp = e.timestamp ?? lastStamp;
      this.db
        .insert(t.events)
        .values({
          id: e.id,
          sessionId,
          seq: e.seq,
          timestamp: e.timestamp,
          sortKey: lastStamp,
          category: e.category,
          toolName: e.toolName,
          toolUseId: e.toolUseId,
          status: e.status,
          summary: e.summary,
          detailsJson: e.details ? JSON.stringify(e.details) : null,
          isSidechain: e.isSidechain,
        })
        .onConflictDoUpdate({
          target: t.events.id,
          set: {
            seq: e.seq,
            sortKey: lastStamp,
            category: e.category,
            status: e.status,
            summary: e.summary,
            detailsJson: e.details ? JSON.stringify(e.details) : null,
          },
        })
        .run();
    }
    for (const f of s.files) {
      this.db
        .insert(t.fileActivities)
        .values({
          id: f.id,
          sessionId,
          eventId: f.eventId,
          path: f.path,
          operation: f.operation,
          timestamp: f.timestamp,
          source: f.source,
          diffJson: f.diff ? JSON.stringify(f.diff) : null,
        })
        .onConflictDoUpdate({
          target: t.fileActivities.id,
          set: { operation: f.operation, diffJson: f.diff ? JSON.stringify(f.diff) : null },
        })
        .run();
    }
    for (const c of s.commands) {
      this.db
        .insert(t.commands)
        .values({ ...c, sessionId })
        .onConflictDoUpdate({
          target: t.commands.id,
          set: { exitCode: c.exitCode, isError: c.isError, output: c.output, durationMs: c.durationMs },
        })
        .run();
    }

    // Jetons par source : une source ne fait que grandir (on garde le plus grand total connu),
    // et le total de la session est la somme des sources (agent principal + sous-agents).
    for (const [source, tk] of Object.entries(s.tokenSources)) {
      this.raw
        .prepare(
          `insert into token_sources (session_id, source, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, reasoning_tokens)
           values (@sid, @source, @input, @output, @cacheRead, @cacheWrite, @reasoning)
           on conflict (session_id, source) do update set
             input_tokens = max(input_tokens, excluded.input_tokens),
             output_tokens = max(output_tokens, excluded.output_tokens),
             cache_read_tokens = max(cache_read_tokens, excluded.cache_read_tokens),
             cache_write_tokens = max(cache_write_tokens, excluded.cache_write_tokens),
             reasoning_tokens = max(coalesce(reasoning_tokens, excluded.reasoning_tokens), coalesce(excluded.reasoning_tokens, reasoning_tokens))`,
        )
        .run({ sid: sessionId, source, ...tk });
    }
    this.raw
      .prepare(
        `update sessions set
           input_tokens = (select sum(input_tokens) from token_sources where session_id = @id),
           output_tokens = (select sum(output_tokens) from token_sources where session_id = @id),
           cache_read_tokens = (select sum(cache_read_tokens) from token_sources where session_id = @id),
           cache_write_tokens = (select sum(cache_write_tokens) from token_sources where session_id = @id),
           reasoning_tokens = (select sum(reasoning_tokens) from token_sources where session_id = @id)
         where id = @id`,
      )
      .run({ id: sessionId });

    // Ordre chronologique commun : les événements d'un fichier importé à part (sous-agent)
    // s'intercalent par horodatage ; l'ordre du fichier départage les égalités.
    // Lecture de l'ordre d'abord, écriture ensuite : une sous-requête qui relit la table
    // pendant sa mise à jour donnerait des numéros en double.
    const ordered = this.raw
      .prepare('select id from events where session_id = ? order by sort_key is null, sort_key, seq, id')
      .pluck()
      .all(sessionId) as string[];
    const setSeq = this.raw.prepare('update events set seq = ? where id = ?');
    ordered.forEach((id, n) => setSeq.run(n, id));

    // Bornes temporelles recalculées sur l'ensemble des événements connus.
    this.raw
      .prepare(
        `update sessions set
           started_at = (select min(timestamp) from events where session_id = @id),
           -- Un seul instant connu (Aider ne date que le démarrage) : fin inconnue, pas une durée nulle.
           ended_at = (select nullif(max(timestamp), min(timestamp)) from events where session_id = @id)
         where id = @id`,
      )
      .run({ id: sessionId });

    const after = this.raw.prepare('select count(*) as n from events where session_id = ?').get(sessionId) as { n: number };
    return after.n - before.n;
  }

  listImports(limit = 50): ImportRecord[] {
    const rows = this.raw.prepare('select * from imports order by created_at desc limit ?').all(limit) as Row[];
    return rows.map((r) => ({
      id: String(r.id),
      fileName: String(r.file_name),
      source: r.source as ImportRecord['source'],
      adapter: (r.adapter as string | null) ?? null,
      status: r.status as ImportRecord['status'],
      sessionsCount: Number(r.sessions_count),
      eventsCount: Number(r.events_count),
      newEventsCount: Number(r.new_events_count),
      warnings: parseJson<ImportWarning[]>(r.warnings_json, []),
      error: (r.error as string | null) ?? null,
      createdAt: String(r.created_at),
    }));
  }

  importedHashes(): Set<string> {
    const rows = this.raw.prepare("select file_hash from imports where status in ('success','partial')").all() as { file_hash: string }[];
    return new Set(rows.map((r) => r.file_hash));
  }

  // ───────────────────────── Sessions ─────────────────────────

  private sessionSelect(where = '1=1') {
    return `
      select s.*,
        (select count(*) from events e where e.session_id = s.id) as events_count,
        (select count(*) from commands c where c.session_id = s.id) as commands_count,
        (select count(distinct f.path) from file_activities f where f.session_id = s.id) as files_count,
        (select count(*) from events e where e.session_id = s.id and e.category = 'error') as errors_count
      from sessions s
      where ${where}`;
  }

  private toSession(r: Row): SessionSummary {
    const started = r.started_at ? Date.parse(String(r.started_at)) : NaN;
    const ended = r.ended_at ? Date.parse(String(r.ended_at)) : NaN;
    return {
      id: String(r.id),
      externalId: String(r.external_id),
      adapter: String(r.adapter),
      title: (r.title as string | null) ?? null,
      projectPath: (r.project_path as string | null) ?? null,
      gitBranch: (r.git_branch as string | null) ?? null,
      agentVersion: (r.agent_version as string | null) ?? null,
      model: (r.model as string | null) ?? null,
      startedAt: (r.started_at as string | null) ?? null,
      endedAt: (r.ended_at as string | null) ?? null,
      durationMs: Number.isFinite(started) && Number.isFinite(ended) ? ended - started : null,
      isDemo: Boolean(r.is_demo),
      eventsCount: Number(r.events_count ?? 0),
      commandsCount: Number(r.commands_count ?? 0),
      filesCount: Number(r.files_count ?? 0),
      errorsCount: Number(r.errors_count ?? 0),
      tokens:
        r.input_tokens === null || r.input_tokens === undefined
          ? null
          : {
              input: Number(r.input_tokens),
              output: Number(r.output_tokens ?? 0),
              cacheRead: Number(r.cache_read_tokens ?? 0),
              cacheWrite: Number(r.cache_write_tokens ?? 0),
              reasoning: r.reasoning_tokens === null || r.reasoning_tokens === undefined ? null : Number(r.reasoning_tokens),
            },
    };
  }

  listSessions(opts: { q?: string } = {}): SessionSummary[] {
    const params: unknown[] = [];
    let where = '1=1';
    if (opts.q) {
      where = "(s.title like ? escape '\\' or s.project_path like ? escape '\\' or s.external_id like ? escape '\\')";
      const p = likePattern(opts.q);
      params.push(p, p, p);
    }
    const rows = this.raw.prepare(`${this.sessionSelect(where)} order by s.started_at desc`).all(...params) as Row[];
    return rows.map((r) => this.toSession(r));
  }

  getSession(id: string): SessionSummary | null {
    const row = this.raw.prepare(this.sessionSelect('s.id = ?')).get(id) as Row | undefined;
    return row ? this.toSession(row) : null;
  }

  deleteSession(id: string): boolean {
    return this.raw.prepare('delete from sessions where id = ?').run(id).changes > 0;
  }

  deleteDemo(): number {
    const n = this.raw.prepare('delete from sessions where is_demo = 1').run().changes;
    this.raw.prepare("delete from imports where source = 'demo'").run();
    return n;
  }

  hasDemo(): boolean {
    return Boolean(this.raw.prepare('select 1 from sessions where is_demo = 1 limit 1').get());
  }

  deleteAll() {
    this.raw.transaction(() => {
      this.raw.prepare('delete from sessions').run();
      this.raw.prepare('delete from imports').run();
    })();
  }

  // ───────────────────────── Événements ─────────────────────────

  private toEvent(r: Row): EventRecord {
    return {
      id: String(r.id),
      sessionId: String(r.session_id),
      seq: Number(r.seq),
      timestamp: (r.timestamp as string | null) ?? null,
      category: r.category as EventCategory,
      toolName: (r.tool_name as string | null) ?? null,
      toolUseId: (r.tool_use_id as string | null) ?? null,
      status: (r.status as EventRecord['status']) ?? null,
      summary: String(r.summary),
      details: parseJson<Record<string, unknown> | null>(r.details_json, null),
      isSidechain: Boolean(r.is_sidechain),
    };
  }

  listEvents(sessionId: string): EventRecord[] {
    const rows = this.raw.prepare('select * from events where session_id = ? order by seq asc').all(sessionId) as Row[];
    return rows.map((r) => this.toEvent(r));
  }

  getEvent(id: string): EventRecord | null {
    const row = this.raw.prepare('select * from events where id = ?').get(id) as Row | undefined;
    return row ? this.toEvent(row) : null;
  }

  // ───────────────────────── Fichiers ─────────────────────────

  listFiles(opts: { operation?: FileOperation; q?: string; sessionId?: string } = {}): FileSummary[] {
    const where: string[] = [];
    const params: unknown[] = [];
    if (opts.q) {
      const m = ftsPhrase(opts.q);
      if (m) {
        where.push('f.rowid in (select rowid from files_fts where files_fts match ?)');
        params.push(m);
      } else {
        where.push("f.path like ? escape '\\'");
        params.push(likePattern(opts.q));
      }
    }
    if (opts.sessionId) {
      where.push('f.session_id = ?');
      params.push(opts.sessionId);
    }
    const having = opts.operation ? `having sum(f.operation = '${opts.operation === 'create' ? 'create' : opts.operation === 'edit' ? 'edit' : 'delete'}') > 0` : '';
    const rows = this.raw
      .prepare(
        `select f.path,
           group_concat(distinct f.operation) as ops,
           count(*) as count,
           max(f.timestamp) as last_activity,
           count(distinct f.session_id) as sessions_count,
           (select f2.operation from file_activities f2 where f2.path = f.path order by f2.timestamp desc limit 1) as last_op,
           (select f2.session_id from file_activities f2 where f2.path = f.path order by f2.timestamp desc limit 1) as last_session
         from file_activities f
         ${where.length ? `where ${where.join(' and ')}` : ''}
         group by f.path
         ${having}
         order by last_activity desc
         limit 2000`,
      )
      .all(...params) as Row[];
    const titles = this.sessionTitles();
    return rows.map((r) => ({
      path: String(r.path),
      operations: String(r.ops ?? '').split(',').filter(Boolean) as FileOperation[],
      lastOperation: r.last_op as FileOperation,
      count: Number(r.count),
      lastActivity: (r.last_activity as string | null) ?? null,
      sessionId: String(r.last_session),
      sessionTitle: titles.get(String(r.last_session)) ?? null,
      sessionsCount: Number(r.sessions_count),
    }));
  }

  fileActivities(path: string): FileActivityRecord[] {
    const rows = this.raw
      .prepare(
        `select f.*, s.title as session_title from file_activities f join sessions s on s.id = f.session_id
         where f.path = ? order by f.timestamp asc`,
      )
      .all(path) as Row[];
    return rows.map((r) => this.toFileActivity(r));
  }

  /** Toutes les commandes d'une session (texte et issue connue), dans l'ordre. */
  sessionCommandOutcomes(sessionId: string): { command: string; isError: boolean | null }[] {
    return (this.raw.prepare('select command, is_error from commands where session_id = ? order by timestamp, rowid').all(sessionId) as Row[]).map((r) => ({
      command: String(r.command),
      isError: r.is_error === null ? null : Boolean(r.is_error),
    }));
  }

  sessionFileActivities(sessionId: string): FileActivityRecord[] {
    const rows = this.raw
      .prepare(
        `select f.*, s.title as session_title from file_activities f join sessions s on s.id = f.session_id
         where f.session_id = ? order by f.timestamp asc`,
      )
      .all(sessionId) as Row[];
    return rows.map((r) => this.toFileActivity(r));
  }

  private toFileActivity(r: Row): FileActivityRecord {
    return {
      id: String(r.id),
      sessionId: String(r.session_id),
      sessionTitle: (r.session_title as string | null) ?? null,
      eventId: String(r.event_id),
      path: String(r.path),
      operation: r.operation as FileOperation,
      timestamp: (r.timestamp as string | null) ?? null,
      source: r.source as 'tool' | 'command',
      diff: parseJson<FileDiff | null>(r.diff_json, null),
    };
  }

  private sessionTitles(): Map<string, string | null> {
    const rows = this.raw.prepare('select id, title from sessions').all() as { id: string; title: string | null }[];
    return new Map(rows.map((r) => [r.id, r.title]));
  }

  // ───────────────────────── Commandes ─────────────────────────

  /** 100 commandes par défaut, 500 au plus par page ; `limit: null` les renvoie toutes (exports). */
  listCommands(opts: { q?: string; sessionId?: string; status?: 'success' | 'error' | 'unknown'; limit?: number | null; offset?: number } = {}): {
    total: number;
    items: CommandRecord[];
  } {
    const where: string[] = [];
    const params: unknown[] = [];
    if (opts.q) {
      const m = ftsPhrase(opts.q);
      if (m) {
        where.push('c.rowid in (select rowid from commands_fts where commands_fts match ?)');
        params.push(m);
      } else {
        where.push("(c.command like ? escape '\\' or c.description like ? escape '\\')");
        const p = likePattern(opts.q);
        params.push(p, p);
      }
    }
    if (opts.sessionId) {
      where.push('c.session_id = ?');
      params.push(opts.sessionId);
    }
    if (opts.status === 'success') where.push('c.is_error = 0');
    if (opts.status === 'error') where.push('c.is_error = 1');
    if (opts.status === 'unknown') where.push('c.is_error is null');
    const w = where.length ? `where ${where.join(' and ')}` : '';
    const total = (this.raw.prepare(`select count(*) as n from commands c ${w}`).get(...params) as { n: number }).n;
    const rows = this.raw
      .prepare(
        `select c.*, s.title as session_title from commands c join sessions s on s.id = c.session_id ${w}
         order by c.timestamp desc limit ? offset ?`,
      )
      .all(...params, opts.limit === null ? -1 : Math.min(opts.limit ?? 100, 500), opts.offset ?? 0) as Row[];
    return {
      total,
      items: rows.map((r) => ({
        id: String(r.id),
        sessionId: String(r.session_id),
        sessionTitle: (r.session_title as string | null) ?? null,
        eventId: String(r.event_id),
        command: String(r.command),
        description: (r.description as string | null) ?? null,
        timestamp: (r.timestamp as string | null) ?? null,
        exitCode: r.exit_code === null || r.exit_code === undefined ? null : Number(r.exit_code),
        isError: r.is_error === null || r.is_error === undefined ? null : Boolean(r.is_error),
        output: (r.output as string | null) ?? null,
        durationMs: r.duration_ms === null || r.duration_ms === undefined ? null : Number(r.duration_ms),
      })),
    };
  }

  // ───────────────────────── Statistiques ─────────────────────────

  overview(): OverviewStats {
    const one = <T>(q: string, ...p: unknown[]) => this.raw.prepare(q).get(...p) as T;
    const counts = one<Row>(`select
        (select count(*) from sessions) as sessions,
        (select count(*) from events) as events,
        (select count(*) from commands) as commands,
        (select count(distinct path) from file_activities) as files,
        (select count(*) from events where category = 'error') as errors,
        (select count(*) from events where category = 'success') as successes`);
    const avg = one<{ v: number | null }>(
      `select avg((julianday(ended_at) - julianday(started_at)) * 86400000) as v
       from sessions where started_at is not null and ended_at is not null`,
    );

    const activityByDay = this.raw
      .prepare(
        `select date(timestamp, 'localtime') as day, count(*) as events, count(distinct session_id) as sessions
         from events where timestamp is not null group by day order by day desc limit 30`,
      )
      .all() as { day: string; events: number; sessions: number }[];

    const commandsBySession = (
      this.raw
        .prepare(
          `select s.id, s.title, s.external_id, count(c.id) as commands from sessions s
           left join commands c on c.session_id = s.id group by s.id order by s.started_at desc limit 12`,
        )
        .all() as Row[]
    )
      .map((r) => ({ sessionId: String(r.id), label: sessionLabel(r), commands: Number(r.commands) }))
      .reverse();

    const fileChangesByDay = this.raw
      .prepare(
        `select date(timestamp, 'localtime') as day,
           sum(operation = 'create') as "create", sum(operation = 'edit') as edit, sum(operation = 'delete') as "delete"
         from file_activities where timestamp is not null group by day order by day desc limit 30`,
      )
      .all() as { day: string; create: number; edit: number; delete: number }[];

    const recentEvents = (
      this.raw
        .prepare(
          `select e.*, s.title as session_title from events e join sessions s on s.id = e.session_id
           where e.category in ('user_message','command','file_create','file_edit','file_delete','error')
           order by e.timestamp desc limit 12`,
        )
        .all() as Row[]
    ).map((r) => ({ ...this.toEvent(r), sessionTitle: (r.session_title as string | null) ?? null }));

    return {
      sessions: Number(counts.sessions),
      events: Number(counts.events),
      commands: Number(counts.commands),
      filesModified: Number(counts.files),
      errors: Number(counts.errors),
      successes: Number(counts.successes),
      avgDurationMs: avg.v === null ? null : Math.round(avg.v),
      hasDemo: this.hasDemo(),
      activityByDay: activityByDay.reverse(),
      commandsBySession,
      fileChangesByDay: fileChangesByDay.reverse().map((d) => ({
        day: d.day,
        create: Number(d.create),
        edit: Number(d.edit),
        delete: Number(d.delete),
      })),
      categoryBreakdown: this.categoryBreakdown(null),
      recentEvents,
    };
  }

  private categoryBreakdown(cutoff: string | null): { category: EventCategory; count: number }[] {
    const rows = this.raw
      .prepare(
        `select category, count(*) as count from events ${cutoff ? 'where timestamp >= ?' : ''}
         group by category order by count desc`,
      )
      .all(...(cutoff ? [cutoff] : [])) as { category: EventCategory; count: number }[];
    return rows;
  }

  analytics(period: Period, now = new Date()): AnalyticsStats {
    const cutoff = periodCutoff(period, now);
    const ev = cutoff ? 'e.timestamp >= @cutoff' : '1=1';
    const p = cutoff ? { cutoff } : {};

    const totals = this.raw
      .prepare(
        `select count(*) as events, sum(e.category = 'error') as errors, count(distinct e.session_id) as sessions
         from events e where ${ev}`,
      )
      .get(p) as Row;

    const avg = this.raw
      .prepare(
        `select avg((julianday(ended_at) - julianday(started_at)) * 86400000) as v from sessions
         where started_at is not null and ended_at is not null ${cutoff ? 'and ended_at >= @cutoff' : ''}`,
      )
      .get(p) as { v: number | null };

    const topSessions = (
      this.raw
        .prepare(
          `select s.id, s.title, s.external_id, count(e.id) as events from events e join sessions s on s.id = e.session_id
           where ${ev} group by s.id order by events desc limit 8`,
        )
        .all(p) as Row[]
    ).map((r) => ({ sessionId: String(r.id), label: sessionLabel(r), events: Number(r.events) }));

    const topFiles = (
      this.raw
        .prepare(
          `select f.path, count(*) as count from file_activities f
           where ${cutoff ? 'f.timestamp >= @cutoff' : '1=1'} group by f.path order by count desc limit 8`,
        )
        .all(p) as Row[]
    ).map((r) => ({ path: String(r.path), count: Number(r.count) }));

    // Commandes regroupées par leur premier mot (programme appelé).
    const cmdRows = this.raw
      .prepare(`select c.command from commands c where ${cutoff ? 'c.timestamp >= @cutoff' : '1=1'}`)
      .all(p) as { command: string }[];
    const counter = new Map<string, number>();
    for (const { command } of cmdRows) {
      const key = commandKey(command);
      if (key) counter.set(key, (counter.get(key) ?? 0) + 1);
    }
    const topCommands = [...counter.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([command, count]) => ({ command, count }));

    const daily = this.raw
      .prepare(
        `select date(e.timestamp, 'localtime') as day, count(*) as events, sum(e.category = 'error') as errors,
           count(distinct e.session_id) as sessions
         from events e where e.timestamp is not null and ${ev} group by day order by day asc`,
      )
      .all(p) as { day: string; events: number; errors: number; sessions: number }[];

    const events = Number(totals.events ?? 0);
    const errors = Number(totals.errors ?? 0);
    return {
      period,
      sessions: Number(totals.sessions ?? 0),
      events,
      errors,
      avgDurationMs: avg.v === null ? null : Math.round(avg.v),
      errorRate: events > 0 ? errors / events : null,
      topSessions,
      topFiles,
      topCommands,
      errorsByDay: daily.map((d) => ({ day: d.day, errors: Number(d.errors), events: Number(d.events) })),
      dailyActivity: daily.map((d) => ({ day: d.day, events: Number(d.events), sessions: Number(d.sessions) })),
      categoryBreakdown: this.categoryBreakdown(cutoff),
    };
  }

  // ───────────────────────── Recherche ─────────────────────────

  search(q: string, limit = 8): SearchResults {
    const p = likePattern(q);
    // Index FTS5 trigram dès 3 caractères ; LIKE en dessous (le trigram ne peut rien indexer).
    const any = ftsPhrase(q);
    const inSummary = ftsPhrase(q, 'summary');
    const inCommand = ftsPhrase(q, 'command');
    const sessions = (
      this.raw
        .prepare(
          `select id, title, project_path from sessions
           where title like @p escape '\\' or project_path like @p escape '\\' or external_id like @p escape '\\'
           order by started_at desc limit @limit`,
        )
        .all({ p, limit }) as Row[]
    ).map((r) => ({ id: String(r.id), title: (r.title as string | null) ?? null, projectPath: (r.project_path as string | null) ?? null }));

    const messages = (
      this.raw
        .prepare(
          `select id, session_id, summary, category from events
           where category in ('user_message','assistant_message') and ${
             any ? 'rowid in (select rowid from events_fts where events_fts match @any)' : "(summary like @p escape '\\' or details_json like @p escape '\\')"
           }
           order by timestamp desc limit @limit`,
        )
        .all({ p, any, limit }) as Row[]
    ).map((r) => ({ eventId: String(r.id), sessionId: String(r.session_id), summary: String(r.summary), category: r.category as EventCategory }));

    const commands = (
      this.raw
        .prepare(
          `select event_id, session_id, command from commands
           where ${inCommand ? 'rowid in (select rowid from commands_fts where commands_fts match @inCommand)' : "command like @p escape '\\'"}
           order by timestamp desc limit @limit`,
        )
        .all({ p, inCommand, limit }) as Row[]
    ).map((r) => ({ eventId: String(r.event_id), sessionId: String(r.session_id), command: String(r.command) }));

    const files = (
      this.raw
        .prepare(
          `select event_id, session_id, path, operation from file_activities
           where ${any ? 'rowid in (select rowid from files_fts where files_fts match @any)' : "path like @p escape '\\'"}
           group by path order by max(timestamp) desc limit @limit`,
        )
        .all({ p, any, limit }) as Row[]
    ).map((r) => ({ eventId: String(r.event_id), sessionId: String(r.session_id), path: String(r.path), operation: r.operation as FileOperation }));

    const events = (
      this.raw
        .prepare(
          `select id, session_id, summary, category from events
           where category not in ('user_message','assistant_message') and ${
             inSummary ? 'rowid in (select rowid from events_fts where events_fts match @inSummary)' : "summary like @p escape '\\'"
           }
           order by timestamp desc limit @limit`,
        )
        .all({ p, inSummary, limit }) as Row[]
    ).map((r) => ({ eventId: String(r.id), sessionId: String(r.session_id), summary: String(r.summary), category: r.category as EventCategory }));

    return { query: q, sessions, messages, commands, files, events };
  }

  // ───────────────────────── Paramètres ─────────────────────────

  getSettings(): AppSettings {
    const rows = this.db.select().from(t.settings).all();
    const map = new Map(rows.map((r) => [r.key, r.value]));
    return {
      claudeProjectsDir: map.get('claudeProjectsDir') ?? DEFAULT_SETTINGS.claudeProjectsDir,
      codexSessionsDir: map.get('codexSessionsDir') ?? DEFAULT_SETTINGS.codexSessionsDir,
      aiderProjectsDir: map.get('aiderProjectsDir') ?? DEFAULT_SETTINGS.aiderProjectsDir,
      maxImportMb: Number(map.get('maxImportMb') ?? DEFAULT_SETTINGS.maxImportMb),
      watchEnabled: map.has('watchEnabled') ? map.get('watchEnabled') === 'true' : DEFAULT_SETTINGS.watchEnabled,
    };
  }

  saveSettings(values: Partial<AppSettings>): AppSettings {
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) continue;
      this.db
        .insert(t.settings)
        .values({ key, value: String(value) })
        .onConflictDoUpdate({ target: t.settings.key, set: { value: String(value) } })
        .run();
    }
    return this.getSettings();
  }

  sessionCount(): number {
    return (this.raw.prepare('select count(*) as n from sessions').get() as { n: number }).n;
  }
}

/** Clé de regroupement d'une commande : programme appelé (+ sous-commande pour les outils courants). */
export function commandKey(command: string): string | null {
  const first = command.trim().split('\n')[0] ?? '';
  const cleaned = first.replace(/^(?:sudo\s+|cd\s+\S+\s*&&\s*|[A-Z_][A-Z0-9_]*=\S+\s+)+/g, '');
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  const bin = tokens[0];
  if (!bin) return null;
  const withSub = new Set(['npm', 'pnpm', 'yarn', 'git', 'docker', 'cargo', 'go', 'pip', 'npx', 'bun', 'kubectl']);
  const sub = tokens[1];
  return withSub.has(bin) && sub && !sub.startsWith('-') ? `${bin} ${sub}` : bin;
}
