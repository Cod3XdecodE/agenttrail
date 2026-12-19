import { createHash } from 'node:crypto';

export function stableId(...parts: (string | number | null | undefined)[]): string {
  return createHash('sha256')
    .update(parts.map((p) => String(p ?? '')).join('\u0000'))
    .digest('hex')
    .slice(0, 24);
}

export function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** Résumé sur une ligne, tronqué proprement. */
export function oneLine(text: string, max = 180): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

export function firstLine(text: string, max = 180): string {
  const line = text.split('\n').find((l) => l.trim().length > 0) ?? '';
  return oneLine(line, max);
}

/** Tronque un texte volumineux avant stockage, en le signalant. */
export function clip(text: string, max = 20_000): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n… [${text.length - max} caractères tronqués par AgentTrail]`;
}

export function normalizeTimestamp(value: unknown): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const t = new Date(value);
  return Number.isNaN(t.getTime()) ? null : t.toISOString();
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function str(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}
