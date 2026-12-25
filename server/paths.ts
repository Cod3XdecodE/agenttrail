import { existsSync } from 'node:fs';
import os from 'node:os';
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
/**
 * Dépôt cloné : `data/` à la racine du projet. Paquet installé par npm ou npx : dossier de données
 * de l'utilisateur, car celui du paquet est effacé à chaque mise à jour.
 */
export function defaultDbPath(root: string, env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home = os.homedir()): string {
  if (!root.split(/[\/]/).includes('node_modules')) return path.join(root, 'data', 'agenttrail.sqlite');
  const base =
    platform === 'win32'
      ? env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')
      : platform === 'darwin'
        ? path.join(home, 'Library', 'Application Support')
        : env.XDG_DATA_HOME || path.join(home, '.local', 'share');
  return path.join(base, 'agenttrail-local', 'agenttrail.sqlite');
}

export const DEFAULT_DB_PATH = defaultDbPath(PROJECT_ROOT);
