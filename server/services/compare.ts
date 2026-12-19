import type { EventCategory, FileOperation, SessionComparison, SessionSummary } from '../../shared/types.js';
import { EVENT_CATEGORIES } from '../../shared/types.js';
import type { Store } from './store.js';

/** Nombre maximal de lignes par liste (commandes, fichiers) renvoyées par la comparaison. */
export const COMPARE_LIST_LIMIT = 500;

/** Commande comparable : espaces de début et de fin retirés, espaces internes réduits. */
export function normalizeCommand(command: string): string {
  return command.trim().replace(/\s+/g, ' ');
}

/**
 * Chemin comparable : relatif au dossier du projet quand il s'y trouve, pour rapprocher les
 * chemins absolus (Claude Code, Codex) des chemins relatifs (Aider) et deux copies d'un projet.
 */
export function normalizePath(file: string, projectPath: string | null): string {
  const p = file.replace(/\\/g, '/');
  const root = projectPath?.replace(/\\/g, '/').replace(/\/+$/, '');
  if (root && p.startsWith(`${root}/`)) return p.slice(root.length + 1);
  return p.replace(/^\.\//, '');
}

type Side = 'a' | 'b';

/**
 * Compare deux sessions à partir des seules données enregistrées : répartition des
 * événements, commandes (exécutions et échecs connus), fichiers touchés. Aucun score.
 */
export function compareSessions(store: Store, aId: string, bId: string): SessionComparison | null {
  const a = store.getSession(aId);
  const b = store.getSession(bId);
  if (!a || !b) return null;
  const sides: [Side, SessionSummary][] = [
    ['a', a],
    ['b', b],
  ];

  const cat = new Map<EventCategory, { a: number; b: number }>(EVENT_CATEGORIES.map((c) => [c, { a: 0, b: 0 }]));
  const commands = new Map<string, { command: string; a: { runs: number; errors: number; unknown: number }; b: { runs: number; errors: number; unknown: number } }>();
  const files = new Map<string, { path: string; a: FileOperation[]; b: FileOperation[] }>();

  for (const [side, s] of sides) {
    for (const e of store.listEvents(s.id)) cat.get(e.category)![side]++;
    for (const c of store.sessionCommandOutcomes(s.id)) {
      const key = normalizeCommand(c.command);
      const row = commands.get(key) ?? { command: key, a: { runs: 0, errors: 0, unknown: 0 }, b: { runs: 0, errors: 0, unknown: 0 } };
      row[side].runs++;
      if (c.isError === true) row[side].errors++;
      else if (c.isError === null) row[side].unknown++;
      commands.set(key, row);
    }
    for (const f of store.sessionFileActivities(s.id)) {
      const key = normalizePath(f.path, s.projectPath);
      const row = files.get(key) ?? { path: key, a: [], b: [] };
      if (!row[side].includes(f.operation)) row[side].push(f.operation);
      files.set(key, row);
    }
  }

  // Ordre : éléments communs, puis propres à A, puis propres à B ; à l'intérieur, par fréquence.
  const group = (x: { a: unknown; b: unknown }, has: (v: unknown) => boolean) => (has(x.a) && has(x.b) ? 0 : has(x.a) ? 1 : 2);
  const ran = (v: unknown) => (v as { runs: number }).runs > 0;
  const touched = (v: unknown) => (v as FileOperation[]).length > 0;
  const cmdList = [...commands.values()].sort((x, y) => group(x, ran) - group(y, ran) || y.a.runs + y.b.runs - (x.a.runs + x.b.runs) || x.command.localeCompare(y.command));
  const fileList = [...files.values()].sort((x, y) => group(x, touched) - group(y, touched) || x.path.localeCompare(y.path));

  return {
    a,
    b,
    categories: [...cat.entries()].filter(([, v]) => v.a || v.b).map(([category, v]) => ({ category, ...v })),
    commands: cmdList.slice(0, COMPARE_LIST_LIMIT),
    commandsTotal: cmdList.length,
    files: fileList.slice(0, COMPARE_LIST_LIMIT),
    filesTotal: fileList.length,
  };
}
