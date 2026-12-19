import { motion } from 'framer-motion';
import { Download, FlaskConical, GitBranch, GitCompareArrows, Layers, Search, Trash2, Upload } from 'lucide-react';
import { useState } from 'react';
import type { SessionSummary } from '../../../shared/types';
import { ExportDialog } from '../components/ExportDialog';
import { EmptyState, ErrorState, Loader, PageHeader } from '../components/ui';
import { useApi, useDataVersion } from '../hooks/useApi';
import { useDebounce } from '../hooks/useDebounce';
import { apiSend, enc } from '../lib/api';
import { agentLabel, fmtDate, fmtDuration, fmtNumber, sessionName } from '../lib/format';
import { Link, timelineUrl } from '../lib/router';

export function SessionsPage({ onImport }: { onImport: () => void }) {
  const [q, setQ] = useState('');
  const debounced = useDebounce(q.trim());
  const { data, loading, error, reload } = useApi<SessionSummary[]>(`/sessions${debounced ? `?q=${enc(debounced)}` : ''}`);
  const [exportId, setExportId] = useState<string | null>(null);
  const { bump } = useDataVersion();

  const remove = async (s: SessionSummary) => {
    if (!window.confirm(`Supprimer la session « ${sessionName(s)} » de la base locale ?\nLe fichier JSONL d’origine n’est pas modifié.`)) return;
    await apiSend('DELETE', `/sessions/${enc(s.id)}`);
    bump();
  };

  return (
    <>
      <PageHeader
        title="Sessions"
        description="Toutes les sessions importées, de la plus récente à la plus ancienne."
        actions={
          <>
            <label className="relative">
              <span className="sr-only">Filtrer les sessions</span>
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted" aria-hidden />
              <input className="input w-60 pl-8" placeholder="Filtrer par titre ou projet…" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
            <a className="btn" href="/api/export/stats.csv" download>
              <Download className="size-4" aria-hidden /> Statistiques CSV
            </a>
          </>
        }
      />
      {error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : loading && !data ? (
        <Loader />
      ) : !data || data.length === 0 ? (
        <EmptyState
          icon={Layers}
          title={debounced ? 'Aucune session ne correspond' : 'Aucune session importée'}
          description={debounced ? 'Essayez un autre terme.' : 'Importez un fichier JSONL de Claude Code ou de Codex CLI pour commencer.'}
          action={!debounced && <button className="btn-primary" onClick={onImport}><Upload className="size-4" /> Importer</button>}
        />
      ) : (
        <div className="grid gap-3">
          {data.map((s, i) => (
            <motion.article key={s.id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i * 0.02, 0.3) }} className="card group flex flex-col gap-3 p-4 transition-colors hover:border-[#3a3a3a] md:flex-row md:items-center">
              <Link to={timelineUrl(s.id)} className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  {s.isDemo && (
                    <span className="chip border-orange/40 text-orange">
                      <FlaskConical className="size-3" /> fictive
                    </span>
                  )}
                  <h2 className="truncate text-sm font-medium group-hover:text-orange">{sessionName(s)}</h2>
                </div>
                <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                  <span className="truncate font-mono">{s.projectPath ?? 'Projet inconnu'}</span>
                  {s.gitBranch && (
                    <span className="inline-flex items-center gap-1">
                      <GitBranch className="size-3" aria-hidden />
                      {s.gitBranch}
                    </span>
                  )}
                  <span>{fmtDate(s.startedAt)}</span>
                  {s.model && <span>{s.model}</span>}
                  {agentLabel(s.adapter) && !s.isDemo && <span className="chip">{agentLabel(s.adapter)}</span>}
                </p>
              </Link>
              <dl className="grid shrink-0 grid-cols-5 gap-4 text-center text-xs">
                {[
                  ['Durée', fmtDuration(s.durationMs)],
                  ['Événements', fmtNumber(s.eventsCount)],
                  ['Commandes', fmtNumber(s.commandsCount)],
                  ['Fichiers', fmtNumber(s.filesCount)],
                  ['Erreurs', fmtNumber(s.errorsCount)],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-muted">{k}</dt>
                    <dd className={`mt-0.5 tabular-nums ${k === 'Erreurs' && s.errorsCount > 0 ? 'text-red' : ''}`}>{v}</dd>
                  </div>
                ))}
              </dl>
              <div className="flex shrink-0 gap-1">
                <Link to={`/comparer?a=${encodeURIComponent(s.id)}`} className="btn-ghost" aria-label={`Comparer ${sessionName(s)}`} title="Comparer avec une autre session">
                  <GitCompareArrows className="size-4" />
                </Link>
                <button className="btn-ghost" onClick={() => setExportId(s.id)} aria-label={`Exporter ${sessionName(s)}`} title="Exporter">
                  <Download className="size-4" />
                </button>
                <button className="btn-ghost hover:text-red" onClick={() => void remove(s)} aria-label={`Supprimer ${sessionName(s)}`} title="Supprimer">
                  <Trash2 className="size-4" />
                </button>
              </div>
            </motion.article>
          ))}
        </div>
      )}
      <ExportDialog sessionId={exportId} onClose={() => setExportId(null)} />
    </>
  );
}
