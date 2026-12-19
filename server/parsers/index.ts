import type { AgentAdapter, ParseResult } from './types.js';
import { claudeCodeAdapter } from './claude-code.js';
import { codexAdapter } from './codex.js';
import { aiderAdapter } from './aider.js';

/** Adaptateurs disponibles. Ajouter ici les futurs agents. */
export const ADAPTERS: AgentAdapter[] = [claudeCodeAdapter, codexAdapter, aiderAdapter];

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
  return ADAPTERS.find((a) => a.detect(sample)) ?? ADAPTERS.find((a) => a.detectText?.(text)) ?? null;
}

export function parseHistory(text: string, adapterId?: string): ParseResult {
  if (!text.trim()) throw new ParseError('Le fichier est vide.');
  const adapter = adapterId ? ADAPTERS.find((a) => a.id === adapterId) : detectAdapter(text);
  if (!adapter) {
    throw new ParseError(
      "Format non reconnu. AgentTrail prend actuellement en charge les fichiers JSONL de Claude Code (~/.claude/projects/<projet>/<session>.jsonl) de Codex CLI (~/.codex/sessions/AAAA/MM/JJ/rollout-….jsonl) et d'Aider (.aider.chat.history.md, à la racine du projet). Les fichiers Codex compressés (.jsonl.zst) doivent d'abord être décompressés avec « zstd -d ».",
    );
  }
  return adapter.parse(text);
}
