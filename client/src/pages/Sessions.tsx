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
import { lang, tr } from '../lib/i18n';

export function SessionsPage({ onImport }: { onImport: () => void }) {
  const [q, setQ] = useState('');
  const debounced = useDebounce(q.trim());
  const { data, loading, error, reload } = useApi<SessionSummary[]>(`/sessions${debounced ? `?q=${enc(debounced)}` : ''}`);
  const [exportId, setExportId] = useState<string | null>(null);
  const { bump } = useDataVersion();

  const remove = async (s: SessionSummary) => {
    if (!window.confirm(tr(`Supprimer la session « ${sessionName(s)} » de la base locale ?\nLe fichier JSONL d’origine n’est pas modifié.`, `Delete the session “${sessionName(s)}” from the local database?\nThe original JSONL file is not modified.`))) return;
    await apiSend('DELETE', `/sessions/${enc(s.id)}`);
    bump();
  };

  return (
    <>
      <PageHeader
        title="Sessions"
        description={tr('Toutes les sessions importées, de la plus récente à la plus ancienne.', 'All imported sessions, newest first.')}
        actions={
          <>
            <label className="relative">
              <span className="sr-only">{tr('Filtrer les sessions', 'Filter sessions')}</span>
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted" aria-hidden />
              <input className="input w-60 pl-8" placeholder={tr('Filtrer par titre ou projet…', 'Filter by title or project…')} value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
            <a className="btn" href={`/api/export/stats.csv?lang=${lang}`} download>
              <Download className="size-4" aria-hidden /> {tr('Statistiques CSV', 'CSV statistics')}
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
          title={debounced ? tr('Aucune session ne correspond', 'No matching session') : tr('Aucune session importée', 'No sessions imported')}
          description={debounced ? tr('Essayez un autre terme.', 'Try another term.') : tr('Importez un fichier JSONL de Claude Code ou de Codex CLI pour commencer.', 'Import a Claude Code, Codex CLI or Aider history to get started.')}
          action={!debounced && <button className="btn-primary" onClick={onImport}><Upload className="size-4" /> {tr('Importer', 'Import')}</button>}
        />
      ) : (
        <div className="grid gap-3">
          {data.map((s, i) => (
            <motion.article key={s.id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i * 0.02, 0.3) }} className="card group flex flex-col gap-3 p-4 transition-colors hover:border-[#3a3a3a] md:flex-row md:items-center">
              <Link to={timelineUrl(s.id)} className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  {s.isDemo && (
                    <span className="chip border-orange/40 text-orange">
                      <FlaskConical className="size-3" /> {tr('fictive', 'fictional')}
                    </span>
                  )}
                  <h2 className="truncate text-sm font-medium group-hover:text-orange">{sessionName(s)}</h2>
                </div>
                <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                  <span className="truncate font-mono">{s.projectPath ?? tr('Projet inconnu', 'Unknown project')}</span>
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
                  [tr('Durée', 'Duration'), fmtDuration(s.durationMs)],
                  [tr('Événements', 'Events'), fmtNumber(s.eventsCount)],
                  [tr('Commandes', 'Commands'), fmtNumber(s.commandsCount)],
                  [tr('Fichiers', 'Files'), fmtNumber(s.filesCount)],
                  [tr('Erreurs', 'Errors'), fmtNumber(s.errorsCount)],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-muted">{k}</dt>
                    <dd className={`mt-0.5 tabular-nums ${k === tr('Erreurs', 'Errors') && s.errorsCount > 0 ? 'text-red' : ''}`}>{v}</dd>
                  </div>
                ))}
              </dl>
              <div className="flex shrink-0 gap-1">
                <Link to={`/comparer?a=${encodeURIComponent(s.id)}`} className="btn-ghost" aria-label={`${tr('Comparer', 'Compare')} ${sessionName(s)}`} title={tr('Comparer avec une autre session', 'Compare with another session')}>
                  <GitCompareArrows className="size-4" />
                </Link>
                <button className="btn-ghost" onClick={() => setExportId(s.id)} aria-label={`${tr('Exporter', 'Export')} ${sessionName(s)}`} title={tr('Exporter', 'Export')}>
                  <Download className="size-4" />
                </button>
                <button className="btn-ghost hover:text-red" onClick={() => void remove(s)} aria-label={`${tr('Supprimer', 'Delete')} ${sessionName(s)}`} title={tr('Supprimer', 'Delete')}>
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
