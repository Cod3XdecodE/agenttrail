import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { AppSettings, ImportRecord } from '../../shared/types.js';
import type { Store } from './store.js';
import { claudeSubagentFiles, PathError, readSessionFile, resolveLocalImport, safeResolve } from './discovery.js';

/**
 * Importe un fichier de session local (chemin vérifié dans un dossier autorisé, taille
 * limitée, fichiers binaires refusés). Pour Claude Code, les transcriptions de
 * sous-agents sont importées avec leur session. Rien n'est jamais exécuté.
 */
export async function importLocalSession(store: Store, settings: AppSettings, requested: string): Promise<ImportRecord | { fileName: string; status: 'failed'; error: string }> {
  const maxBytes = settings.maxImportMb * 1048576;
  try {
    const { agent, real } = await resolveLocalImport(settings, requested, maxBytes);
    const text = await readSessionFile(real, maxBytes);
    if (text.includes('\0')) throw new PathError('Fichier binaire refusé : un fichier texte JSONL est attendu.');
    const record: ImportRecord = store.importText({ fileName: path.basename(real).replace(/\.zst$/, ''), text, source: 'local' });
    if (agent === 'claude-code' && record.status !== 'failed') {
      const root = path.dirname(path.dirname(real));
      let subagents = 0;
      for (const sub of await claudeSubagentFiles(real)) {
        try {
          const subReal = await safeResolve(root, sub, maxBytes);
          const r = store.importText({ fileName: path.basename(subReal), text: await fs.readFile(subReal, 'utf8'), source: 'local' });
          if (r.status === 'failed') continue;
          subagents++;
          record.eventsCount += r.eventsCount;
          record.newEventsCount += r.newEventsCount;
          if (record.status === 'duplicate' && r.newEventsCount > 0) record.status = 'success';
        } catch (err) {
          if (!(err instanceof PathError)) throw err;
        }
      }
      if (subagents) record.subagents = subagents;
    }
    return record;
  } catch (err) {
    if (!(err instanceof PathError)) throw err;
    return { fileName: path.basename(requested), status: 'failed', error: err.message };
  }
}
