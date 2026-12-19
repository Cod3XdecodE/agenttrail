import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Copy as Duplicate, FolderSearch, Loader2, UploadCloud, X, XCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { AppSettings, DiscoveryResult, ImportRecord, LocalAgent } from '../../../shared/types';
import { useApi, useDataVersion } from '../hooks/useApi';
import { apiSend, uploadFile } from '../lib/api';
import { agentLabel, fmtBytes, fmtRelative } from '../lib/format';

type Result = Pick<ImportRecord, 'fileName' | 'status' | 'error'> & Partial<ImportRecord>;

interface Job {
  name: string;
  progress: number;
  phase: 'envoi' | 'analyse' | 'terminé';
  result?: Result;
}

const STATUS = {
  success: { icon: CheckCircle2, cls: 'text-orange', label: 'Importé' },
  partial: { icon: AlertTriangle, cls: 'text-orange', label: 'Importé avec avertissements' },
  duplicate: { icon: Duplicate, cls: 'text-muted', label: 'Déjà importé' },
  failed: { icon: XCircle, cls: 'text-red', label: 'Échec' },
} as const;

export function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [tab, setTab] = useState<'file' | 'local'>('file');
  const [jobs, setJobs] = useState<Job[]>([]);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const { bump } = useDataVersion();
  const settings = useApi<AppSettings>(open ? '/settings' : null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    dialogRef.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  useEffect(() => {
    if (open) setJobs([]);
  }, [open]);

  const maxBytes = (settings.data?.maxImportMb ?? 50) * 1048576;

  const update = (i: number, patch: Partial<Job>) => setJobs((js) => js.map((j, k) => (k === i ? { ...j, ...patch } : j)));

  async function importFiles(files: File[]) {
    if (files.length === 0) return;
    setBusy(true);
    const base = jobs.length;
    setJobs((js) => [...js, ...files.map((f) => ({ name: f.name, progress: 0, phase: 'envoi' as const }))]);
    for (const [k, file] of files.entries()) {
      const i = base + k;
      if (!/\.(jsonl|ndjson|json|md)$/i.test(file.name)) {
        const error = /\.jsonl\.zst$/i.test(file.name)
          ? 'Session Codex compressée : importez-la depuis l’onglet « Sessions locales », ou décompressez-la avec « zstd -d ».'
          : 'Extension non prise en charge : un fichier .jsonl (Claude Code, Codex) ou .aider.chat.history.md (Aider) est attendu.';
        update(i, { phase: 'terminé', progress: 1, result: { fileName: file.name, status: 'failed', error } });
        continue;
      }
      if (file.size > maxBytes) {
        update(i, { phase: 'terminé', progress: 1, result: { fileName: file.name, status: 'failed', error: `Fichier trop volumineux (${fmtBytes(file.size)}, limite : ${fmtBytes(maxBytes)}).` } });
        continue;
      }
      try {
        const result = await uploadFile<ImportRecord>(file, (p) => update(i, { progress: p, phase: p >= 1 ? 'analyse' : 'envoi' }));
        update(i, { phase: 'terminé', progress: 1, result });
      } catch (e) {
        update(i, { phase: 'terminé', progress: 1, result: { fileName: file.name, status: 'failed', error: (e as Error).message } });
      }
    }
    setBusy(false);
    bump();
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/70 p-4 pt-[8vh] backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
          <motion.div
            ref={dialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="import-title"
            className="card w-full max-w-2xl p-0 shadow-2xl shadow-black outline-none"
            initial={{ y: 12, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 12, opacity: 0 }}
            transition={{ duration: 0.18 }}
          >
            <header className="flex items-center justify-between border-b border-line px-5 py-4">
              <div>
                <h2 id="import-title" className="text-base font-semibold">
                  Importer des sessions
                </h2>
                <p className="text-xs text-muted">Fichiers JSONL de Claude Code ou de Codex CLI · traitement local, rien n’est envoyé sur Internet.</p>
              </div>
              <button className="btn-ghost" onClick={onClose} disabled={busy} aria-label="Fermer">
                <X className="size-4" />
              </button>
            </header>

            <div className="flex gap-1 border-b border-line px-5 pt-3" role="tablist">
              {[
                { id: 'file', label: 'Depuis un fichier', icon: UploadCloud },
                { id: 'local', label: 'Sessions locales', icon: FolderSearch },
              ].map((t) => (
                <button
                  key={t.id}
                  role="tab"
                  aria-selected={tab === t.id}
                  onClick={() => setTab(t.id as 'file' | 'local')}
                  className={`-mb-px flex items-center gap-2 border-b-2 px-3 pb-2.5 text-sm transition-colors ${tab === t.id ? 'border-orange text-fg' : 'border-transparent text-muted hover:text-fg'}`}
                >
                  <t.icon className="size-4" aria-hidden /> {t.label}
                </button>
              ))}
            </div>

            <div className="p-5">
              {tab === 'file' ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDrag(true);
                  }}
                  onDragLeave={() => setDrag(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDrag(false);
                    void importFiles([...e.dataTransfer.files]);
                  }}
                  className={`flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-10 text-center transition-colors ${drag ? 'border-orange bg-orange/5' : 'border-line bg-bg-2'}`}
                >
                  <UploadCloud className="size-8 text-orange" aria-hidden />
                  <div>
                    <p className="text-sm">Glissez-déposez vos fichiers .jsonl ou .aider.chat.history.md ici</p>
                    <p className="mt-1 text-xs text-muted">
                      Emplacements habituels : <code className="font-mono">~/.claude/projects/&lt;projet&gt;/&lt;session&gt;.jsonl</code> (Claude Code), <code className="font-mono">~/.codex/sessions/AAAA/MM/JJ/rollout-….jsonl</code> (Codex CLI) et <code className="font-mono">&lt;projet&gt;/.aider.chat.history.md</code> (Aider) · limite {fmtBytes(maxBytes)} par fichier
                    </p>
                  </div>
                  <button className="btn-primary" onClick={() => inputRef.current?.click()} disabled={busy}>
                    Choisir des fichiers
                  </button>
                  <input
                    ref={inputRef}
                    type="file"
                    accept=".jsonl,.ndjson,.json,.md,application/x-ndjson,text/markdown"
                    multiple
                    className="hidden"
                    data-testid="import-input"
                    onChange={(e) => {
                      void importFiles([...(e.target.files ?? [])]);
                      e.target.value = '';
                    }}
                  />
                </div>
              ) : (
                <LocalDiscovery
                  busy={busy}
                  onImport={async (paths) => {
                    setBusy(true);
                    const base = jobs.length;
                    setJobs((js) => [...js, ...paths.map((p) => ({ name: p.split('/').pop() ?? p, progress: 0.5, phase: 'analyse' as const }))]);
                    try {
                      const results = await apiSend<Result[]>('POST', '/discover/import', { paths });
                      setJobs((js) => js.map((j, k) => (k >= base ? { ...j, phase: 'terminé', progress: 1, result: results[k - base] } : j)));
                    } catch (e) {
                      setJobs((js) => js.map((j, k) => (k >= base ? { ...j, phase: 'terminé', progress: 1, result: { fileName: j.name, status: 'failed', error: (e as Error).message } } : j)));
                    }
                    setBusy(false);
                    bump();
                  }}
                />
              )}

              {jobs.length > 0 && (
                <ul className="mt-5 space-y-2" aria-live="polite" aria-label="Résultats de l’importation">
                  {jobs.map((job, i) => {
                    const st = job.result ? STATUS[job.result.status] : null;
                    return (
                      <li key={`${job.name}-${i}`} className="rounded-xl border border-line bg-bg-2 p-3">
                        <div className="flex items-center gap-3">
                          {st ? <st.icon className={`size-4 shrink-0 ${st.cls}`} aria-hidden /> : <Loader2 className="size-4 shrink-0 animate-spin text-orange" aria-hidden />}
                          <span className="min-w-0 flex-1 truncate font-mono text-xs" title={job.name}>
                            {job.name}
                          </span>
                          <span className="shrink-0 text-xs text-muted">{st ? st.label : job.phase === 'envoi' ? `Envoi ${Math.round(job.progress * 100)} %` : 'Analyse…'}</span>
                        </div>
                        {!job.result && (
                          <div className="mt-2 h-1 overflow-hidden rounded-full bg-card">
                            <div className={`h-full bg-gradient-to-r from-red to-orange transition-[width] ${job.phase === 'analyse' ? 'animate-pulse' : ''}`} style={{ width: `${Math.max(5, job.progress * 100)}%` }} />
                          </div>
                        )}
                        {job.result && (
                          <div className="mt-1.5 pl-7 text-xs text-muted">
                            {job.result.error && <p className="text-red">{job.result.error}</p>}
                            {job.result.status !== 'failed' && job.result.sessionsCount !== undefined && (
                              <p>
                                {job.result.sessionsCount} session(s) · {job.result.eventsCount} événement(s)
                                {job.result.status !== 'duplicate' && ` · ${job.result.newEventsCount} nouveau(x)`}
                                {job.result.subagents ? ` · ${job.result.subagents} sous-agent(s)` : ''}
                              </p>
                            )}
                            {job.result.warnings && job.result.warnings.length > 0 && (
                              <details className="mt-1">
                                <summary className="cursor-pointer">{job.result.warnings.length} avertissement(s)</summary>
                                <ul className="mt-1 max-h-32 space-y-0.5 overflow-y-auto">
                                  {job.result.warnings.map((w, k) => (
                                    <li key={k}>
                                      {w.line !== null ? `Ligne ${w.line} : ` : ''}
                                      {w.message}
                                    </li>
                                  ))}
                                </ul>
                              </details>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function LocalDiscovery({ busy, onImport }: { busy: boolean; onImport: (paths: string[]) => Promise<void> }) {
  const { data, loading, error, reload } = useApi<DiscoveryResult>('/discover');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [agent, setAgent] = useState<LocalAgent | 'all'>('all');

  if (loading) return <div className="flex items-center gap-2 py-8 text-sm text-muted"><Loader2 className="size-4 animate-spin" /> Recherche des sessions locales…</div>;
  if (error) return <p className="text-sm text-red">{error}</p>;
  if (!data) return null;

  const sources = data.sources.filter((src) => src.available);
  if (sources.length === 0)
    return (
      <div className="rounded-xl border border-line bg-bg-2 p-5 text-sm">
        <p>Aucun dossier de sessions trouvé.</p>
        <ul className="mt-1 space-y-0.5 text-xs text-muted">
          {data.sources.map((src) => (
            <li key={src.agent}>
              {src.label} : <code className="font-mono">{src.directory}</code>
            </li>
          ))}
        </ul>
        <p className="mt-1 text-xs text-muted">Vous pouvez modifier ces dossiers dans les Paramètres.</p>
      </div>
    );

  const files = data.files.filter((f) => agent === 'all' || f.agent === agent);
  const toggle = (p: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(p)) n.delete(p);
      else n.add(p);
      return n;
    });
  const notImported = files.filter((f) => !f.imported).map((f) => f.path);
  const count = (a: LocalAgent) => data.files.filter((f) => f.agent === a).length;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="Filtrer par agent">
        <button type="button" className={`chip ${agent === 'all' ? 'chip-active' : ''}`} onClick={() => setAgent('all')}>
          Toutes ({data.files.length})
        </button>
        {data.sources.map((src) => (
          <button
            key={src.agent}
            type="button"
            className={`chip ${agent === src.agent ? 'chip-active' : ''}`}
            onClick={() => setAgent(src.agent)}
            title={src.available ? src.directory : src.directory ? `Dossier introuvable : ${src.directory}` : 'Dossier à choisir dans les Paramètres'}
          >
            {src.label} ({src.available ? count(src.agent) : src.directory ? 'introuvable' : 'non configuré'})
          </button>
        ))}
      </div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted">
          {files.length} session(s) ·{' '}
          {sources.map((src, i) => (
            <span key={src.agent}>
              {i > 0 && ', '}
              <code className="font-mono">{src.directory}</code>
            </span>
          ))}
        </p>
        <div className="flex gap-2">
          <button className="btn" disabled={busy || notImported.length === 0} onClick={() => void onImport(notImported).then(reload)}>
            Importer les nouvelles ({notImported.length})
          </button>
          <button className="btn-primary" disabled={busy || selected.size === 0} onClick={() => void onImport([...selected]).then(() => { setSelected(new Set()); reload(); })}>
            Importer la sélection ({selected.size})
          </button>
        </div>
      </div>
      {files.length === 0 ? (
        <p className="text-sm text-muted">Aucune session pour cet agent.</p>
      ) : (
        <ul className="max-h-72 space-y-1 overflow-y-auto pr-1">
          {files.map((f) => (
            <li key={f.path}>
              <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-transparent px-2.5 py-2 hover:border-line hover:bg-bg-2">
                <input type="checkbox" className="accent-[#FF7138]" checked={selected.has(f.path)} onChange={() => toggle(f.path)} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{f.project}</span>
                  <span className="block truncate font-mono text-[11px] text-muted">
                    {f.fileName}
                    {f.subagents > 0 && <span className="font-sans"> · {f.subagents} sous-agent{f.subagents > 1 ? 's' : ''}</span>}
                  </span>
                </span>
                <span className="chip shrink-0">{agentLabel(f.agent)}</span>
                <span className="shrink-0 text-right text-[11px] text-muted">
                  {fmtBytes(f.sizeBytes)}
                  <br />
                  {fmtRelative(f.modifiedAt)}
                </span>
                {f.imported && <span className="chip shrink-0">déjà importée</span>}
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
