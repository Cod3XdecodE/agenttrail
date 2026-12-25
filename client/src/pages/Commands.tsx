import { ChevronDown, ExternalLink, Search, ShieldAlert, TerminalSquare } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { CommandRecord, SessionSummary } from '../../../shared/types';
import { CopyButton, EmptyState, ErrorState, Loader, PageHeader, Segmented, StatusBadge } from '../components/ui';
import { useApi } from '../hooks/useApi';
import { useDebounce } from '../hooks/useDebounce';
import { fmtDate, fmtDuration, fmtNumber, sessionName } from '../lib/format';
import { Link, timelineUrl, useRouter } from '../lib/router';
import { tr } from '../lib/i18n';

const LIMIT = 100;

export function CommandsPage() {
  const { params } = useRouter();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'all' | 'success' | 'error' | 'unknown'>('all');
  const [sessionId, setSessionId] = useState(params.get('session') ?? '');
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const debounced = useDebounce(q.trim());
  const sessions = useApi<SessionSummary[]>('/sessions');

  useEffect(() => setOffset(0), [debounced, status, sessionId]);

  const p = new URLSearchParams({ limit: String(LIMIT), offset: String(offset) });
  if (debounced) p.set('q', debounced);
  if (status !== 'all') p.set('status', status);
  if (sessionId) p.set('sessionId', sessionId);
  const { data, loading, error, reload } = useApi<{ total: number; items: CommandRecord[] }>(`/commands?${p.toString()}`);

  return (
    <>
      <PageHeader title={tr('Commandes', 'Commands')} description={tr('Historique des commandes shell lancées par l’agent.', 'History of shell commands run by the agent.')} />
      <div className="mb-4 flex items-start gap-2 rounded-xl border border-line bg-bg-2 px-4 py-2.5 text-xs text-muted">
        <ShieldAlert className="mt-0.5 size-4 shrink-0 text-orange" aria-hidden />
        {tr('Ces commandes sont des données historiques en lecture seule : AgentTrail ne les exécute jamais.', 'These commands are read-only historical data: AgentTrail never runs them.')}
      </div>
      <div className="card mb-3 flex flex-wrap items-center gap-2 p-3">
        <label className="relative min-w-56 flex-1">
          <span className="sr-only">{tr('Rechercher une commande', 'Search commands')}</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted" aria-hidden />
          <input className="input pl-8 font-mono" placeholder="npm, git, docker…" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <Segmented
          label={tr('Filtrer par résultat', 'Filter by result')}
          value={status}
          onChange={setStatus}
          options={[
            { value: 'all', label: tr('Toutes', 'All') },
            { value: 'success', label: tr('Réussies', 'Succeeded') },
            { value: 'error', label: tr('En erreur', 'Failed') },
            { value: 'unknown', label: tr('Sans résultat', 'No result') },
          ]}
        />
        <select className="input w-56" value={sessionId} onChange={(e) => setSessionId(e.target.value)} aria-label={tr('Filtrer par session', 'Filter by session')}>
          <option value="">{tr('Toutes les sessions', 'All sessions')}</option>
          {sessions.data?.map((s) => (
            <option key={s.id} value={s.id}>
              {sessionName(s)}
            </option>
          ))}
        </select>
      </div>

      {error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : loading && !data ? (
        <Loader />
      ) : !data || data.items.length === 0 ? (
        <EmptyState icon={TerminalSquare} title={tr('Aucune commande', 'No commands')} description={debounced || status !== 'all' || sessionId ? tr('Aucune commande ne correspond à ces filtres.', 'No commands match these filters.') : tr('Les commandes exécutées par l’agent apparaîtront ici.', 'Commands run by the agent will appear here.')} />
      ) : (
        <>
          <ul className="card divide-y divide-line-soft overflow-hidden" data-testid="commands-list">
            {data.items.map((c) => {
              const isOpen = open === c.id;
              const st = c.isError === null ? 'pending' : c.isError ? 'error' : 'success';
              return (
                <li key={c.id}>
                  <div className="flex items-start gap-3 px-4 py-3">
                    <button className="flex min-w-0 flex-1 items-start gap-3 text-left" onClick={() => setOpen(isOpen ? null : c.id)} aria-expanded={isOpen}>
                      <span className="mt-0.5 font-mono text-xs text-orange">$</span>
                      <span className="min-w-0 flex-1">
                        <code className={`block font-mono text-[12.5px] ${isOpen ? 'whitespace-pre-wrap break-all' : 'truncate'}`}>{c.command}</code>
                        <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted">
                          <span>{fmtDate(c.timestamp)}</span>
                          <span className="truncate">{c.sessionTitle ?? c.sessionId}</span>
                          {c.description && <span className="truncate">{tr('« ', '“')}{c.description}{tr(' »', '”')}</span>}
                        </span>
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center gap-2">
                      <StatusBadge status={st} />
                      {c.exitCode !== null && <span className="rounded-md bg-bg-2 px-1.5 py-0.5 font-mono text-[10px] text-muted">{tr('code', 'exit')} {c.exitCode}</span>}
                      <CopyButton text={c.command} label={tr('Copier la commande', 'Copy command')} />
                      <Link to={timelineUrl(c.sessionId, c.eventId)} className="btn-ghost" title={tr('Voir dans la chronologie', 'View in timeline')} aria-label={tr('Voir dans la chronologie', 'View in timeline')}>
                        <ExternalLink className="size-3.5" />
                      </Link>
                      <ChevronDown className={`size-4 text-muted transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden />
                    </div>
                  </div>
                  {isOpen && (
                    <div className="space-y-2 border-t border-line-soft bg-bg-2/50 px-4 py-3 pl-10 text-xs">
                      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-muted">
                        <div>
                          <dt className="inline">{tr('Code de sortie : ', 'Exit code: ')}</dt>
                          <dd className="inline text-fg">{c.exitCode ?? (c.isError === false ? tr('non communiqué (succès)', 'not reported (success)') : tr('non disponible', 'not available'))}</dd>
                        </div>
                        <div>
                          <dt className="inline">{tr('Durée : ', 'Duration: ')}</dt>
                          <dd className="inline text-fg" title={tr('Écart entre l’appel et le résultat dans l’historique', 'Time between the call and its result in the history')}>
                            {c.durationMs !== null ? `${fmtDuration(c.durationMs)} ${tr('(horodatages)', '(from timestamps)')}` : tr('non disponible', 'not available')}
                          </dd>
                        </div>
                      </dl>
                      <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-bg p-3 font-mono text-[12px] leading-5">{c.output ?? tr('Aucun résultat enregistré.', 'No result recorded.')}</pre>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="mt-3 flex items-center justify-between text-xs text-muted">
            <span>
              {fmtNumber(offset + 1)}–{fmtNumber(offset + data.items.length)} {tr('sur', 'of')} {fmtNumber(data.total)} {tr('commande(s)', 'command(s)')}
            </span>
            <div className="flex gap-2">
              <button className="btn" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - LIMIT))}>
                {tr('Précédentes', 'Previous')}
              </button>
              <button className="btn" disabled={offset + LIMIT >= data.total} onClick={() => setOffset(offset + LIMIT)}>
                {tr('Suivantes', 'Next')}
              </button>
            </div>
          </div>
        </>
      )}
    </>
  );
}
