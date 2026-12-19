import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Remonte l'arborescence jusqu'au dossier contenant package.json. */
function findPackageRoot(start: string): string {
  let dir = start;
  for (;;) {
    if (existsSync(path.join(dir, 'package.json')) && existsSync(path.join(dir, 'drizzle'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error('Impossible de localiser la racine du projet AgentTrail.');
    dir = parent;
  }
}

export const PROJECT_ROOT = findPackageRoot(path.dirname(fileURLToPath(import.meta.url)));
export const MIGRATIONS_DIR = path.join(PROJECT_ROOT, 'drizzle');
export const CLIENT_DIST_DIR = path.join(PROJECT_ROOT, 'dist', 'client');
export const DEFAULT_DB_PATH = path.join(PROJECT_ROOT, 'data', 'agenttrail.sqlite');
