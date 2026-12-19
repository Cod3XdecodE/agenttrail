import { ExternalLink, FileCode2, Search, X } from 'lucide-react';
import { useState } from 'react';
import { FILE_OPERATION_LABELS, type FileActivityRecord, type FileOperation, type FileSummary } from '../../../shared/types';
import { DiffView } from '../components/DiffView';
import { CopyButton, EmptyState, ErrorState, Loader, PageHeader, Segmented } from '../components/ui';
import { useApi } from '../hooks/useApi';
import { useDebounce } from '../hooks/useDebounce';
import { enc } from '../lib/api';
import { fmtDate, fmtNumber, fmtRelative, shortPath } from '../lib/format';
import { Link, timelineUrl } from '../lib/router';

const OP_CLASS: Record<FileOperation, string> = {
  create: 'text-[#FFC24D] border-[#FFC24D]/30',
  edit: 'text-[#FF9A5C] border-[#FF9A5C]/30',
  delete: 'text-red border-red/30',
};

export function OpBadge({ op }: { op: FileOperation }) {
  return <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] ${OP_CLASS[op]}`}>{FILE_OPERATION_LABELS[op]}</span>;
}

export function FilesPage() {
  const [op, setOp] = useState<'all' | FileOperation>('all');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const debounced = useDebounce(q.trim());
  const params = new URLSearchParams();
  if (op !== 'all') params.set('operation', op);
  if (debounced) params.set('q', debounced);
  const { data, loading, error, reload } = useApi<FileSummary[]>(`/files?${params.toString()}`);

  return (
    <>
      <PageHeader
        title="Activité des fichiers"
        description="Fichiers créés, modifiés ou supprimés par l’agent au cours des sessions importées."
        actions={
          <>
            <Segmented
              label="Filtrer par opération"
              value={op}
              onChange={setOp}
              options={[
                { value: 'all', label: 'Tous' },
                { value: 'create', label: 'Créés' },
                { value: 'edit', label: 'Modifiés' },
                { value: 'delete', label: 'Supprimés' },
              ]}
            />
            <label className="relative">
              <span className="sr-only">Filtrer par chemin</span>
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted" aria-hidden />
              <input className="input w-56 pl-8" placeholder="Filtrer par chemin…" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
          </>
        }
      />
      {error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : loading && !data ? (
        <Loader />
      ) : !data || data.length === 0 ? (
        <EmptyState icon={FileCode2} title="Aucune activité de fichier" description={debounced || op !== 'all' ? 'Aucun fichier ne correspond à ces filtres.' : 'Les créations et modifications de fichiers apparaîtront ici après un import.'} />
      ) : (
        <div className={`grid gap-4 ${selected ? 'xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]' : ''}`}>
          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-line bg-bg-2 text-left text-xs text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Chemin</th>
                    <th className="px-3 py-2.5 font-medium">Opérations</th>
                    <th className="px-3 py-2.5 text-right font-medium">Activités</th>
                    <th className="px-3 py-2.5 font-medium">Dernière activité</th>
                    <th className="hidden px-3 py-2.5 font-medium md:table-cell">Session</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {data.map((f) => (
                    <tr key={f.path} className={`cursor-pointer transition-colors hover:bg-bg-2 ${selected === f.path ? 'bg-bg-2' : ''}`} onClick={() => setSelected(f.path)}>
                      <td className="max-w-[340px] px-4 py-2.5">
                        <button className="block w-full truncate text-left font-mono text-xs hover:text-orange" title={f.path}>
                          {shortPath(f.path, 4)}
                        </button>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap gap-1">
                          {f.operations.map((o) => (
                            <OpBadge key={o} op={o} />
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{fmtNumber(f.count)}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-xs text-muted" title={fmtDate(f.lastActivity)}>
                        {fmtRelative(f.lastActivity)}
                      </td>
                      <td className="hidden max-w-[200px] truncate px-3 py-2.5 text-xs text-muted md:table-cell">
                        {f.sessionTitle ?? f.sessionId}
                        {f.sessionsCount > 1 && ` (+${f.sessionsCount - 1})`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="border-t border-line px-4 py-2 text-xs text-muted">{fmtNumber(data.length)} fichier(s)</p>
          </div>
          {selected && <FileDetail path={selected} onClose={() => setSelected(null)} />}
        </div>
      )}
    </>
  );
}

function FileDetail({ path, onClose }: { path: string; onClose: () => void }) {
  const { data, loading, error } = useApi<FileActivityRecord[]>(`/files/activities?path=${enc(path)}`);
  return (
    <section className="card min-w-0 p-4 xl:sticky xl:top-[61px] xl:max-h-[calc(100vh-90px)] xl:overflow-y-auto" aria-label="Détail du fichier">
      <header className="mb-4 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="label mb-1">Historique du fichier</div>
          <h2 className="break-all font-mono text-xs">{path}</h2>
        </div>
        <div className="flex shrink-0">
          <CopyButton text={path} label="Copier le chemin" />
          <button className="btn-ghost" onClick={onClose} aria-label="Fermer le détail">
            <X className="size-4" />
          </button>
        </div>
      </header>
      {loading && <Loader />}
      {error && <p className="text-sm text-red">{error}</p>}
      <ol className="space-y-4">
        {data?.map((a) => (
          <li key={a.id} className="rounded-xl border border-line bg-bg-2 p-3">
            <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
              <OpBadge op={a.operation} />
              <span className="text-muted">{fmtDate(a.timestamp)}</span>
              <Link to={timelineUrl(a.sessionId, a.eventId)} className="ml-auto inline-flex items-center gap-1 text-muted hover:text-orange">
                {a.sessionTitle ?? 'Session'} <ExternalLink className="size-3" />
              </Link>
            </div>
            {a.source === 'command' ? <p className="text-xs text-muted">Suppression déduite d’une commande « rm » ; aucun contenu n’est disponible.</p> : <DiffView diff={a.diff} />}
          </li>
        ))}
      </ol>
    </section>
  );
}
