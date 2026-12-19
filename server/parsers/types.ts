import type { EventCategory, EventStatus, FileDiff, FileOperation, ImportWarning, TokenUsage } from '../../shared/types.js';

export interface NormalizedEvent {
  id: string;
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

export interface NormalizedFileActivity {
  id: string;
  eventId: string;
  path: string;
  operation: FileOperation;
  timestamp: string | null;
  source: 'tool' | 'command';
  diff: FileDiff | null;
}

export interface NormalizedCommand {
  id: string;
  eventId: string;
  toolUseId: string | null;
  command: string;
  description: string | null;
  timestamp: string | null;
  exitCode: number | null;
  isError: boolean | null;
  output: string | null;
  durationMs: number | null;
}

export interface NormalizedSession {
  externalId: string;
  adapter: string;
  title: string | null;
  projectPath: string | null;
  gitBranch: string | null;
  agentVersion: string | null;
  model: string | null;
  startedAt: string | null;
  endedAt: string | null;
  events: NormalizedEvent[];
  files: NormalizedFileActivity[];
  commands: NormalizedCommand[];
  /** Jetons enregistrés par l'agent ; `null` si l'historique n'en contient pas. */
  tokens: TokenUsage | null;
  /**
   * Même total, ventilé par source : `main` pour l'agent principal, l'`agentId` pour chaque
   * sous-agent. Permet d'additionner des fichiers importés séparément sans double compte.
   */
  tokenSources: Record<string, TokenUsage>;
}

export interface ParseStats {
  lines: number;
  parsedEntries: number;
  ignoredEntries: number;
  invalidLines: number;
}

export interface ParseResult {
  adapter: string;
  sessions: NormalizedSession[];
  warnings: ImportWarning[];
  stats: ParseStats;
}

/**
 * Un adaptateur transforme l'historique brut d'un agent en sessions normalisées.
 * Pour ajouter un agent (Codex, Cursor…), créer un nouvel adaptateur et l'enregistrer
 * dans `server/parsers/index.ts`.
 */
export interface AgentAdapter {
  id: string;
  label: string;
  /** Indique si les premières entrées (déjà décodées) correspondent à ce format. */
  detect(sample: unknown[]): boolean;
  /** Détection sur le texte brut, pour les formats qui ne sont pas du JSONL (Aider : Markdown). */
  detectText?(text: string): boolean;
  parse(text: string): ParseResult;
}
