/**
 * Types partagés entre le serveur et l'interface.
 */

export const EVENT_CATEGORIES = [
  'user_message',
  'assistant_message',
  'tool_call',
  'command',
  'file_create',
  'file_edit',
  'file_delete',
  'error',
  'success',
  'other',
] as const;

export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<EventCategory, string> = {
  user_message: 'Message utilisateur',
  assistant_message: "Réponse de l'assistant",
  tool_call: "Appel d'outil",
  command: 'Exécution de commande',
  file_create: 'Création de fichier',
  file_edit: 'Modification de fichier',
  file_delete: 'Suppression de fichier',
  error: 'Erreur',
  success: 'Opération réussie',
  other: 'Autre événement',
};

export type EventStatus = 'success' | 'error' | 'pending' | null;

export type FileOperation = 'create' | 'edit' | 'delete';

export const FILE_OPERATION_LABELS: Record<FileOperation, string> = {
  create: 'Créé',
  edit: 'Modifié',
  delete: 'Supprimé',
};

export type Period = '24h' | '7d' | '30d' | 'all';

export const PERIOD_LABELS: Record<Period, string> = {
  '24h': '24 heures',
  '7d': '7 jours',
  '30d': '30 jours',
  all: 'Toute la période',
};

/** Hunk au format « structuredPatch » produit par Claude Code. */
export interface DiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: string[];
}

/** Différence disponible pour une activité de fichier. */
export type FileDiff =
  | { kind: 'patch'; hunks: DiffHunk[] }
  | { kind: 'replace'; oldText: string; newText: string }
  | { kind: 'content'; content: string };

/**
 * Jetons consommés, tels que l'agent les a enregistrés (aucune estimation).
 * `input` exclut les jetons lus depuis le cache. `reasoning` (Codex) est une partie de `output`.
 */
export interface TokenUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning: number | null;
}

export interface SessionSummary {
  id: string;
  externalId: string;
  adapter: string;
  title: string | null;
  projectPath: string | null;
  gitBranch: string | null;
  agentVersion: string | null;
  model: string | null;
  startedAt: string | null;
  endedAt: string | null;
  durationMs: number | null;
  isDemo: boolean;
  eventsCount: number;
  commandsCount: number;
  filesCount: number;
  errorsCount: number;
  tokens: TokenUsage | null;
}

export interface CommandTally {
  runs: number;
  /** Exécutions en échec d'après l'historique. */
  errors: number;
  /** Exécutions dont l'issue n'est pas enregistrée. */
  unknown: number;
}

/** Comparaison de deux sessions (données enregistrées uniquement, aucun score). */
export interface SessionComparison {
  a: SessionSummary;
  b: SessionSummary;
  categories: { category: EventCategory; a: number; b: number }[];
  /** Communes d'abord, puis propres à A, puis propres à B ; tronquée à 500 lignes. */
  commands: { command: string; a: CommandTally; b: CommandTally }[];
  commandsTotal: number;
  /** Chemins relatifs au projet quand c'est possible ; tronquée à 500 lignes. */
  files: { path: string; a: FileOperation[]; b: FileOperation[] }[];
  filesTotal: number;
}

export interface EventRecord {
  id: string;
  sessionId: string;
  seq: number;
  timestamp: string | null;
  category: EventCategory;
  toolName: string | null;
  toolUseId: string | null;
  status: EventStatus;
  summary: string;
  details: Record<string, unknown> | null;
  isSidechain: boolean;
}

export interface FileActivityRecord {
  id: string;
  sessionId: string;
  sessionTitle: string | null;
  eventId: string;
  path: string;
  operation: FileOperation;
  timestamp: string | null;
  source: 'tool' | 'command';
  diff: FileDiff | null;
}

export interface FileSummary {
  path: string;
  operations: FileOperation[];
  lastOperation: FileOperation;
  count: number;
  lastActivity: string | null;
  sessionId: string;
  sessionTitle: string | null;
  sessionsCount: number;
}

export interface CommandRecord {
  id: string;
  sessionId: string;
  sessionTitle: string | null;
  eventId: string;
  command: string;
  description: string | null;
  timestamp: string | null;
  exitCode: number | null;
  isError: boolean | null;
  output: string | null;
  durationMs: number | null;
}

export interface OverviewStats {
  sessions: number;
  events: number;
  commands: number;
  filesModified: number;
  errors: number;
  successes: number;
  avgDurationMs: number | null;
  hasDemo: boolean;
  activityByDay: { day: string; sessions: number; events: number }[];
  commandsBySession: { sessionId: string; label: string; commands: number }[];
  fileChangesByDay: { day: string; create: number; edit: number; delete: number }[];
  categoryBreakdown: { category: EventCategory; count: number }[];
  recentEvents: (EventRecord & { sessionTitle: string | null })[];
}

export interface AnalyticsStats {
  period: Period;
  sessions: number;
  events: number;
  errors: number;
  avgDurationMs: number | null;
  errorRate: number | null;
  topSessions: { sessionId: string; label: string; events: number }[];
  topFiles: { path: string; count: number }[];
  topCommands: { command: string; count: number }[];
  errorsByDay: { day: string; errors: number; events: number }[];
  dailyActivity: { day: string; events: number; sessions: number }[];
  categoryBreakdown: { category: EventCategory; count: number }[];
}

export interface SearchResults {
  query: string;
  sessions: { id: string; title: string | null; projectPath: string | null }[];
  messages: { eventId: string; sessionId: string; summary: string; category: EventCategory }[];
  commands: { eventId: string; sessionId: string; command: string }[];
  files: { eventId: string; sessionId: string; path: string; operation: FileOperation }[];
  events: { eventId: string; sessionId: string; summary: string; category: EventCategory }[];
}

export interface ImportRecord {
  id: string;
  fileName: string;
  source: 'upload' | 'local' | 'demo';
  adapter: string | null;
  status: 'success' | 'partial' | 'failed' | 'duplicate';
  sessionsCount: number;
  eventsCount: number;
  newEventsCount: number;
  warnings: ImportWarning[];
  error: string | null;
  createdAt: string;
  /** Import local : transcriptions de sous-agents importées avec la session. */
  subagents?: number;
}

export interface ImportWarning {
  line: number | null;
  message: string;
}

export type LocalAgent = 'claude-code' | 'codex' | 'aider';

export interface LocalSource {
  agent: LocalAgent;
  label: string;
  directory: string;
  available: boolean;
}

export interface DiscoveryResult {
  sources: LocalSource[];
  files: DiscoveredFile[];
}

export interface DiscoveredFile {
  path: string;
  agent: LocalAgent;
  /** Session Codex compressée (.jsonl.zst), décompressée à l'import. */
  compressed: boolean;
  /** Transcriptions de sous-agents trouvées à côté de la session (Claude Code). */
  subagents: number;
  project: string;
  fileName: string;
  sizeBytes: number;
  modifiedAt: string;
  imported: boolean;
}

export interface RedactionFinding {
  type: string;
  label: string;
  preview: string;
  occurrences: number;
}

export interface AppSettings {
  claudeProjectsDir: string;
  codexSessionsDir: string;
  /** Dossier parcouru à la recherche des fichiers .aider.chat.history.md (vide : désactivé). */
  aiderProjectsDir: string;
  maxImportMb: number;
  /** Import automatique des sessions nouvelles ou modifiées dans les dossiers locaux. */
  watchEnabled: boolean;
}

export interface WatchStatus {
  enabled: boolean;
  intervalSeconds: number;
  lastCheckAt: string | null;
  lastImportAt: string | null;
  /** Fichiers importés automatiquement depuis le démarrage du serveur. */
  importedFiles: number;
  lastError: string | null;
}

export interface HealthInfo {
  ok: boolean;
  version: string;
  database: boolean;
  sessions: number;
  /** Sources Claude Code (rétrocompatibilité). */
  localSourceAvailable: boolean;
  localSourcePath: string;
  localSources: LocalSource[];
  watch: WatchStatus;
}

export interface ApiError {
  error: string;
  details?: unknown;
}
