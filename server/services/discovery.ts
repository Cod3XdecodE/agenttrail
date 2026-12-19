import { existsSync, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AppSettings, DiscoveredFile } from '../../shared/types.js';

export class PathError extends Error {}

/** Dossier des sessions Claude Code : paramètre, puis CLAUDE_CONFIG_DIR, puis ~/.claude. */
export function resolveProjectsDir(settings: AppSettings): string {
  if (settings.claudeProjectsDir.trim()) return path.resolve(settings.claudeProjectsDir.trim());
  const configDir = process.env.CLAUDE_CONFIG_DIR?.trim();
  return path.join(configDir ? path.resolve(configDir) : path.join(os.homedir(), '.claude'), 'projects');
}

export function localSourceAvailable(dir: string): boolean {
  return existsSync(dir);
}

export async function discoverSessions(dir: string, importedIds: Set<string>): Promise<DiscoveredFile[]> {
  let projects: string[];
  try {
    projects = await fs.readdir(dir);
  } catch {
    return [];
  }
  const out: DiscoveredFile[] = [];
  for (const project of projects) {
    const projectDir = path.join(dir, project);
    let entries;
    try {
      entries = await fs.readdir(projectDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.jsonl')) continue;
      const full = path.join(projectDir, entry.name);
      try {
        const st = await fs.stat(full);
        out.push({
          path: full,
          project: decodeProjectName(project),
          fileName: entry.name,
          sizeBytes: st.size,
          modifiedAt: st.mtime.toISOString(),
          imported: importedIds.has(entry.name.replace(/\.jsonl$/, '')),
        });
      } catch {
        /* fichier inaccessible : ignoré */
      }
    }
  }
  return out.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
}

/** Claude Code encode le chemin du projet en remplaçant « / » par « - ». */
function decodeProjectName(name: string): string {
  return name.startsWith('-') ? name.replace(/-/g, '/') : name;
}

/**
 * Vérifie qu'un chemin demandé désigne bien un fichier .jsonl situé dans le dossier autorisé
 * (protection contre « ../ », les liens symboliques sortants et les fichiers arbitraires).
 */
export async function safeResolve(root: string, requested: string, maxBytes: number): Promise<string> {
  if (typeof requested !== 'string' || requested.includes('\0')) throw new PathError('Chemin invalide.');
  const realRoot = await fs.realpath(root).catch(() => {
    throw new PathError('Le dossier des sessions locales est introuvable.');
  });
  const resolved = path.resolve(realRoot, requested);
  const real = await fs.realpath(resolved).catch(() => {
    throw new PathError('Fichier introuvable.');
  });
  const rel = path.relative(realRoot, real);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new PathError("Accès refusé : le fichier n'est pas dans le dossier des sessions locales.");
  }
  if (!real.endsWith('.jsonl')) throw new PathError('Seuls les fichiers .jsonl sont acceptés.');
  const st = await fs.stat(real);
  if (!st.isFile()) throw new PathError("Ce chemin n'est pas un fichier.");
  if (st.size > maxBytes) throw new PathError(`Fichier trop volumineux (limite : ${Math.round(maxBytes / 1048576)} Mo).`);
  return real;
}
