import { sqliteTable, text, integer, index, primaryKey, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const imports = sqliteTable(
  'imports',
  {
    id: text('id').primaryKey(),
    fileName: text('file_name').notNull(),
    fileHash: text('file_hash').notNull(),
    source: text('source', { enum: ['upload', 'local', 'demo'] }).notNull(),
    adapter: text('adapter'),
    status: text('status', { enum: ['success', 'partial', 'failed', 'duplicate'] }).notNull(),
    sessionsCount: integer('sessions_count').notNull().default(0),
    eventsCount: integer('events_count').notNull().default(0),
    newEventsCount: integer('new_events_count').notNull().default(0),
    warningsJson: text('warnings_json').notNull().default('[]'),
    error: text('error'),
    createdAt: text('created_at').notNull(),
  },
  (t) => [index('imports_hash_idx').on(t.fileHash), index('imports_created_idx').on(t.createdAt)],
);

export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    externalId: text('external_id').notNull(),
    adapter: text('adapter').notNull(),
    title: text('title'),
    projectPath: text('project_path'),
    gitBranch: text('git_branch'),
    agentVersion: text('agent_version'),
    model: text('model'),
    startedAt: text('started_at'),
    endedAt: text('ended_at'),
    isDemo: integer('is_demo', { mode: 'boolean' }).notNull().default(false),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    cacheReadTokens: integer('cache_read_tokens'),
    cacheWriteTokens: integer('cache_write_tokens'),
    reasoningTokens: integer('reasoning_tokens'),
    lastImportId: text('last_import_id').references(() => imports.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('sessions_adapter_external_idx').on(t.adapter, t.externalId),
    index('sessions_started_idx').on(t.startedAt),
  ],
);

/** Jetons par source d'une session (agent principal, chaque sous-agent). */
export const tokenSources = sqliteTable(
  'token_sources',
  {
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    source: text('source').notNull(),
    inputTokens: integer('input_tokens').notNull(),
    outputTokens: integer('output_tokens').notNull(),
    cacheReadTokens: integer('cache_read_tokens').notNull(),
    cacheWriteTokens: integer('cache_write_tokens').notNull(),
    reasoningTokens: integer('reasoning_tokens'),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.source] })],
);

export const events = sqliteTable(
  'events',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    timestamp: text('timestamp'),
    /** Clé de tri : l'horodatage, ou à défaut celui de l'événement précédent du même fichier. */
    sortKey: text('sort_key'),
    category: text('category').notNull(),
    toolName: text('tool_name'),
    toolUseId: text('tool_use_id'),
    status: text('status'),
    summary: text('summary').notNull(),
    detailsJson: text('details_json'),
    isSidechain: integer('is_sidechain', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [
    index('events_session_seq_idx').on(t.sessionId, t.seq),
    index('events_timestamp_idx').on(t.timestamp),
    index('events_category_idx').on(t.category),
    index('events_tool_use_idx').on(t.toolUseId),
  ],
);

export const fileActivities = sqliteTable(
  'file_activities',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    eventId: text('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    operation: text('operation', { enum: ['create', 'edit', 'delete'] }).notNull(),
    timestamp: text('timestamp'),
    source: text('source', { enum: ['tool', 'command'] }).notNull(),
    diffJson: text('diff_json'),
  },
  (t) => [
    index('files_session_idx').on(t.sessionId),
    index('files_path_idx').on(t.path),
    index('files_timestamp_idx').on(t.timestamp),
  ],
);

export const commands = sqliteTable(
  'commands',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    eventId: text('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    toolUseId: text('tool_use_id'),
    command: text('command').notNull(),
    description: text('description'),
    timestamp: text('timestamp'),
    exitCode: integer('exit_code'),
    isError: integer('is_error', { mode: 'boolean' }),
    output: text('output'),
    durationMs: integer('duration_ms'),
  },
  (t) => [
    index('commands_session_idx').on(t.sessionId),
    index('commands_timestamp_idx').on(t.timestamp),
    index('commands_tool_use_idx').on(t.toolUseId),
  ],
);

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});
