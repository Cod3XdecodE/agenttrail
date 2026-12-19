import { existsSync, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import type { AppSettings, DiscoveredFile, LocalAgent, LocalSource } from '../../shared/types.js';

export class PathError extends Error {}

/** Dossier des sessions Claude Code : paramètre, puis CLAUDE_CONFIG_DIR, puis ~/.claude. */
export function resolveProjectsDir(settings: AppSettings): string {
  if (settings.claudeProjectsDir.trim()) return path.resolve(settings.claudeProjectsDir.trim());
  const configDir = process.env.CLAUDE_CONFIG_DIR?.trim();
  return path.join(configDir ? path.resolve(configDir) : path.join(os.homedir(), '.claude'), 'projects');
}

/**
 * Dossier des sessions Codex CLI : paramètre, puis CODEX_HOME, puis ~/.codex.
 * Codex range ses sessions dans `<CODEX_HOME>/sessions/AAAA/MM/JJ/` et les sessions
 * archivées à plat dans `<CODEX_HOME>/archived_sessions/`.
 */
export function resolveCodexSessionsDir(settings: AppSettings): string {
  if (settings.codexSessionsDir.trim()) return path.resolve(settings.codexSessionsDir.trim());
  const home = process.env.CODEX_HOME?.trim();
  return path.join(home ? path.resolve(home) : path.join(os.homedir(), '.codex'), 'sessions');
}

/** Dossier des sessions Codex archivées, voisin du dossier `sessions`. */
export function codexArchivedDir(sessionsDir: string): string {
  return path.join(path.dirname(sessionsDir), 'archived_sessions');
}

/** Historique d'Aider, écrit à la racine du dépôt Git de chaque projet. */
export const AIDER_FILE = '.aider.chat.history.md';

/** Dossier parcouru pour Aider : uniquement s'il est configuré (Aider n'a pas de dossier central). */
export function resolveAiderRoot(settings: AppSettings): string | null {
  const dir = settings.aiderProjectsDir.trim();
  return dir ? path.resolve(dir.replace(/^~(?=$|\/)/, os.homedir())) : null;
}

export function localSourceAvailable(dir: string): boolean {
  return existsSync(dir);
}

export function localSources(settings: AppSettings): LocalSource[] {
  const claude = resolveProjectsDir(settings);
  const codex = resolveCodexSessionsDir(settings);
  return [
    { agent: 'claude-code', label: 'Claude Code', directory: claude, available: localSourceAvailable(claude) },
    { agent: 'codex', label: 'Codex CLI', directory: codex, available: localSourceAvailable(codex) || localSourceAvailable(codexArchivedDir(codex)) },
    { agent: 'aider', label: 'Aider', directory: resolveAiderRoot(settings) ?? '', available: (() => { const r = resolveAiderRoot(settings); return r !== null && localSourceAvailable(r); })() },
  ];
}

/** Racines autorisées pour l'import local, par agent. */
function allowedRoots(settings: AppSettings): { agent: LocalAgent; root: string }[] {
  const codex = resolveCodexSessionsDir(settings);
  return [
    { agent: 'claude-code', root: resolveProjectsDir(settings) },
    { agent: 'codex', root: codex },
    { agent: 'codex', root: codexArchivedDir(codex) },
    ...(resolveAiderRoot(settings) ? [{ agent: 'aider' as const, root: resolveAiderRoot(settings)! }] : []),
  ];
}

/**
 * `readContent: false` (surveillance) : liste et métadonnées seulement, sans lire le début
 * des fichiers Codex pour en extraire le projet — un passage reste léger même avec des
 * milliers de sessions.
 */
export async function discoverAll(settings: AppSettings, importedIds: Set<string>, opts: { readContent?: boolean } = {}): Promise<DiscoveredFile[]> {
  const codex = resolveCodexSessionsDir(settings);
  const files = [
    ...(await discoverSessions(resolveProjectsDir(settings), importedIds)),
    ...(await discoverCodexSessions([codex, codexArchivedDir(codex)], importedIds, opts.readContent ?? true)),
    ...(await discoverAiderSessions(resolveAiderRoot(settings), importedIds, opts.readContent ?? true, settings.maxImportMb * 1048576)),
  ];
  return files.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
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
          agent: 'claude-code',
          project: decodeProjectName(project),
          fileName: entry.name,
          sizeBytes: st.size,
          modifiedAt: st.mtime.toISOString(),
          imported: importedIds.has(entry.name.replace(/\.jsonl$/, '')),
          compressed: false,
          subagents: (await claudeSubagentFiles(full)).length,
        });
      } catch {
        /* fichier inaccessible : ignoré */
      }
    }
  }
  return out.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
}

/**
 * Transcriptions de sous-agents d'une session Claude Code :
 * `<projet>/<sessionId>/subagents/agent-<agentId>.jsonl`. Les dossiers et fichiers qui sont
 * des liens symboliques sont ignorés.
 */
export async function claudeSubagentFiles(sessionFile: string): Promise<string[]> {
  const sessionDir = sessionFile.replace(/\.jsonl$/, '');
  const dir = path.join(sessionDir, 'subagents');
  try {
    for (const d of [sessionDir, dir]) {
      const st = await fs.lstat(d);
      if (!st.isDirectory()) return [];
    }
    const entries = await fs.readdir(dir, { withFileTypes: true });
    return entries
      .filter((e) => e.isFile() && /^agent-[\w-]+\.jsonl$/.test(e.name))
      .map((e) => path.join(dir, e.name))
      .sort();
  } catch {
    return [];
  }
}

/** Claude Code encode le chemin du projet en remplaçant « / » par « - ». */
function decodeProjectName(name: string): string {
  return name.startsWith('-') ? name.replace(/-/g, '/') : name;
}

const ROLLOUT_NAME = /^rollout-.+\.jsonl(\.zst)?$/;

/**
 * Identifiant de session contenu dans le nom d'un fichier Codex, selon la règle de Codex :
 * `rollout-<AAAA-MM-JJThh-mm-ss>-<thread_id>[_<rollout_id>].jsonl[.zst]`.
 */
export function codexThreadIdFromFileName(name: string): string | null {
  const core = name.replace(/\.zst$/, '').replace(/^rollout-/, '').replace(/\.jsonl$/, '');
  if (core.length < 21 || core[19] !== '-') return null;
  const id = core.slice(20).split('_')[0]!;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id : null;
}

/** Dossier de travail lu dans la première ligne (`session_meta`), sans lire tout le fichier. */
async function readCodexCwd(file: string): Promise<string | null> {
  let handle;
  try {
    handle = await fs.open(file, 'r');
    const buf = Buffer.alloc(256 * 1024);
    const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
    const text = buf.subarray(0, bytesRead).toString('utf8');
    const nl = text.indexOf('\n');
    if (nl === -1) return null;
    const first: unknown = JSON.parse(text.slice(0, nl));
    if (typeof first === 'object' && first !== null && (first as { type?: unknown }).type === 'session_meta') {
      const cwd = (first as { payload?: { cwd?: unknown } }).payload?.cwd;
      return typeof cwd === 'string' && cwd ? cwd : null;
    }
    return null;
  } catch {
    return null;
  } finally {
    await handle?.close();
  }
}

/**
 * Parcourt les dossiers Codex (`sessions/AAAA/MM/JJ/` et `archived_sessions/`).
 * Les liens symboliques ne sont jamais suivis et la profondeur est limitée.
 */
export async function discoverCodexSessions(dirs: string[], importedIds: Set<string>, readContent = true): Promise<DiscoveredFile[]> {
  const out: DiscoveredFile[] = [];
  const walk = async (dir: string, depth: number) => {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory() && depth < 3) {
        await walk(full, depth + 1);
        continue;
      }
      if (!entry.isFile() || !ROLLOUT_NAME.test(entry.name)) continue;
      try {
        const st = await fs.stat(full);
        const compressed = entry.name.endsWith('.zst');
        const threadId = codexThreadIdFromFileName(entry.name);
        const cwd = compressed || !readContent ? null : await readCodexCwd(full);
        out.push({
          path: full,
          agent: 'codex',
          project: cwd ?? (compressed ? 'Session Codex compressée' : 'Projet inconnu'),
          fileName: entry.name,
          sizeBytes: st.size,
          modifiedAt: st.mtime.toISOString(),
          imported: threadId !== null && importedIds.has(threadId),
          compressed,
          subagents: 0,
        });
      } catch {
        /* fichier inaccessible : ignoré */
      }
    }
  };
  for (const d of dirs) await walk(d, 0);
  return out.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
}

/**
 * Vérifie qu'un chemin demandé désigne bien un fichier de session situé dans le dossier autorisé
 * (protection contre « ../ », les liens symboliques sortants et les fichiers arbitraires).
 */
/** `accept` : fichiers acceptés — `.jsonl`, `.jsonl` et `.jsonl.zst` (Codex), ou `.aider.chat.history.md`. */
export async function safeResolve(root: string, requested: string, maxBytes: number, accept: 'jsonl' | 'codex' | 'aider' = 'jsonl'): Promise<string> {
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
  if (accept === 'aider' ? path.basename(real) !== AIDER_FILE : !real.endsWith('.jsonl') && !(accept === 'codex' && real.endsWith('.jsonl.zst'))) {
    throw new PathError(
      accept === 'aider' ? `Seuls les fichiers ${AIDER_FILE} sont acceptés.` : accept === 'codex' ? 'Seuls les fichiers .jsonl et .jsonl.zst sont acceptés.' : 'Seuls les fichiers .jsonl sont acceptés.',
    );
  }
  const st = await fs.stat(real);
  if (!st.isFile()) throw new PathError("Ce chemin n'est pas un fichier.");
  if (st.size > maxBytes) throw new PathError(`Fichier trop volumineux (limite : ${Math.round(maxBytes / 1048576)} Mo).`);
  return real;
}

/** Choisit le dossier autorisé qui contient le chemin demandé, puis le vérifie avec `safeResolve`. */
export async function resolveLocalImport(settings: AppSettings, requested: string, maxBytes: number): Promise<{ agent: LocalAgent; real: string }> {
  if (typeof requested !== 'string' || requested.includes('\0')) throw new PathError('Chemin invalide.');
  const roots = allowedRoots(settings);
  // La racine la plus précise d'abord : le dossier Aider peut contenir les autres (ex. ~).
  const lexical = [...roots]
    .sort((a, b) => b.root.length - a.root.length)
    .find(({ root }) => {
      const rel = path.relative(root, path.resolve(root, requested));
      return rel && !rel.startsWith('..') && !path.isAbsolute(rel);
    });
  // Chemin relatif ou hors de toute racine : la vérification se fait sur la racine Claude Code.
  const { agent, root } = lexical ?? roots[0]!;
  const real = await safeResolve(root, requested, maxBytes, agent === 'claude-code' ? 'jsonl' : agent);
  return { agent, real };
}

/** Lit un fichier de session, en décompressant les sessions Codex `.jsonl.zst`. */
export async function readSessionFile(real: string, maxBytes: number): Promise<string> {
  if (!real.endsWith('.zst')) return fs.readFile(real, 'utf8');
  const decompress = (zlib as unknown as { zstdDecompressSync?: (b: Buffer, o?: { maxOutputLength?: number }) => Buffer }).zstdDecompressSync;
  if (!decompress) {
    throw new PathError('Cette version de Node.js ne sait pas lire les fichiers .zst : décompressez-le avec « zstd -d » ou utilisez Node.js 22.15 ou plus récent.');
  }
  try {
    return decompress(await fs.readFile(real), { maxOutputLength: maxBytes }).toString('utf8');
  } catch (err) {
    if (err instanceof RangeError || (err as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE') {
      throw new PathError(`Fichier décompressé trop volumineux (limite : ${Math.round(maxBytes / 1048576)} Mo).`);
    }
    throw new PathError('Fichier .zst illisible ou corrompu.');
  }
}

/** Dossiers jamais parcourus à la recherche d'historiques Aider. */
const AIDER_SKIP = new Set(['node_modules', '__pycache__', 'venv', 'dist', 'build', 'target']);
const AIDER_MAX_DEPTH = 5;
const AIDER_MAX_DIRS = 20_000;

/** En-têtes de session d'un historique Aider (identifiants calculés comme par l'adaptateur). */
export function aiderSessionIds(text: string): string[] {
  const ids: string[] = [];
  const seen = new Map<string, number>();
  for (const m of text.matchAll(/^# aider chat started at (\d{4}-\d\d-\d\d) (\d\d):(\d\d):(\d\d)\r?$/gm)) {
    const base = `aider-${m[1]}T${m[2]}-${m[3]}-${m[4]}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    ids.push(n > 1 ? `${base}-${n}` : base);
  }
  return ids;
}

/**
 * Cherche les fichiers `.aider.chat.history.md` sous le dossier configuré : profondeur et
 * nombre de dossiers limités, dossiers cachés et dépendances ignorés, liens jamais suivis.
 */
export async function discoverAiderSessions(root: string | null, importedIds: Set<string>, readContent = true, maxBytes = 50 * 1048576): Promise<DiscoveredFile[]> {
  if (!root) return [];
  const out: DiscoveredFile[] = [];
  let visited = 0;
  const walk = async (dir: string, depth: number) => {
    if (++visited > AIDER_MAX_DIRS) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isFile() && entry.name === AIDER_FILE) {
        try {
          const st = await fs.stat(full);
          let imported = false;
          if (readContent && st.size <= maxBytes) {
            const ids = aiderSessionIds(await fs.readFile(full, 'utf8'));
            imported = ids.length > 0 && ids.every((id) => importedIds.has(id));
          }
          out.push({
            path: full,
            agent: 'aider',
            project: dir,
            fileName: entry.name,
            sizeBytes: st.size,
            modifiedAt: st.mtime.toISOString(),
            imported,
            compressed: false,
            subagents: 0,
          });
        } catch {
          /* fichier inaccessible : ignoré */
        }
        continue;
      }
      if (entry.isDirectory() && depth < AIDER_MAX_DEPTH && !entry.name.startsWith('.') && !AIDER_SKIP.has(entry.name)) await walk(full, depth + 1);
    }
  };
  await walk(root, 0);
  return out;
}
