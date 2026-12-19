import { promises as fs } from 'node:fs';
import type { WatchStatus } from '../../shared/types.js';
import type { Store } from './store.js';
import { claudeSubagentFiles, discoverAll } from './discovery.js';
import { importLocalSession } from './local-import.js';

/** Intervalle par défaut entre deux vérifications des dossiers. */
export const DEFAULT_WATCH_INTERVAL_MS = 10_000;

/**
 * Surveillance des dossiers de sessions locales (Claude Code, Codex CLI).
 *
 * Fonctionne par scrutation : à chaque passage, la liste des fichiers est relue et
 * chaque fichier reçoit une empreinte (taille + date de modification, sous-agents
 * compris). Un fichier nouveau ou modifié depuis le passage précédent est importé ;
 * l'import étant idempotent, un fichier en cours d'écriture est simplement complété au
 * passage suivant. Le premier passage après l'activation ne fait que relever l'état
 * existant : les sessions déjà présentes s'importent depuis « Sessions locales ».
 *
 * La scrutation est préférée à `fs.watch` : même comportement sur toutes les plateformes,
 * sur les dossiers réseau et quand un dossier surveillé n'existe pas encore.
 */
export class FolderWatcher {
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<void> | null = null;
  private snapshot: Map<string, string> | null = null;
  private state: Omit<WatchStatus, 'enabled' | 'intervalSeconds'> = {
    lastCheckAt: null,
    lastImportAt: null,
    importedFiles: 0,
    lastError: null,
  };

  constructor(
    private readonly store: Store,
    readonly intervalMs = DEFAULT_WATCH_INTERVAL_MS,
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), this.intervalMs);
    this.timer.unref();
    void this.tick();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  status(): WatchStatus {
    return { enabled: this.store.getSettings().watchEnabled, intervalSeconds: Math.round(this.intervalMs / 1000), ...this.state };
  }

  /** Un passage de surveillance ; les passages ne se chevauchent jamais. */
  tick(): Promise<void> {
    this.running ??= this.check().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async check(): Promise<void> {
    const settings = this.store.getSettings();
    if (!settings.watchEnabled) {
      this.snapshot = null; // la prochaine activation repart d'un nouvel état de référence
      return;
    }
    try {
      const files = await discoverAll(settings, new Set(), { readContent: false });
      const next = new Map<string, string>();
      for (const f of files) next.set(f.path, await fingerprint(f.path, f.sizeBytes, f.modifiedAt, f.agent === 'claude-code'));
      const previous = this.snapshot;
      this.snapshot = next;
      this.state.lastCheckAt = new Date().toISOString();
      this.state.lastError = null;
      if (!previous) return;
      for (const [file, print] of next) {
        if (previous.get(file) === print) continue;
        const r = await importLocalSession(this.store, settings, file);
        if (r.status === 'failed') {
          this.state.lastError = `${r.fileName} : ${r.error}`;
          continue;
        }
        this.state.importedFiles++;
        this.state.lastImportAt = new Date().toISOString();
      }
    } catch (err) {
      this.state.lastError = err instanceof Error ? err.message : String(err);
    }
  }
}

async function fingerprint(file: string, size: number, mtime: string, withSubagents: boolean): Promise<string> {
  let print = `${size}:${mtime}`;
  if (!withSubagents) return print;
  for (const sub of await claudeSubagentFiles(file)) {
    try {
      const st = await fs.lstat(sub);
      print += `|${sub}:${st.size}:${st.mtimeMs}`;
    } catch {
      // fichier disparu entre la liste et la lecture : ignoré
    }
  }
  return print;
}
