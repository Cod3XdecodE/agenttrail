import type { AgentAdapter, ParseResult } from './types.js';
import { claudeCodeAdapter } from './claude-code.js';

/** Adaptateurs disponibles. Ajouter ici les futurs agents (Codex, Cursor…). */
export const ADAPTERS: AgentAdapter[] = [claudeCodeAdapter];

export class ParseError extends Error {}

function sampleEntries(text: string, max = 50): unknown[] {
  const sample: unknown[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (sample.length >= max) break;
    if (!line.trim()) continue;
    try {
      sample.push(JSON.parse(line));
    } catch {
      /* ligne invalide : ignorée pour la détection */
    }
  }
  return sample;
}

export function detectAdapter(text: string): AgentAdapter | null {
  const sample = sampleEntries(text);
  return ADAPTERS.find((a) => a.detect(sample)) ?? null;
}

export function parseHistory(text: string, adapterId?: string): ParseResult {
  if (!text.trim()) throw new ParseError('Le fichier est vide.');
  const adapter = adapterId ? ADAPTERS.find((a) => a.id === adapterId) : detectAdapter(text);
  if (!adapter) {
    throw new ParseError(
      "Format non reconnu. AgentTrail prend actuellement en charge les fichiers JSONL de Claude Code (~/.claude/projects/<projet>/<session>.jsonl).",
    );
  }
  return adapter.parse(text);
}
