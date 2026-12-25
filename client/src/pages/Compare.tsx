import { ArrowLeftRight, GitCompareArrows } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import type { CommandTally, SessionComparison, SessionSummary } from '../../../shared/types';
import { Card, EmptyState, ErrorState, Loader, PageHeader, Segmented } from '../components/ui';
import { useApi } from '../hooks/useApi';
import { enc } from '../lib/api';
import { CATEGORY_STYLES } from '../lib/categories';
import { agentLabel, fmtDate, fmtDuration, fmtNumber, sessionName } from '../lib/format';
import { Link, timelineUrl, useRouter } from '../lib/router';
import { OpBadge } from './Files';
import { tr } from '../lib/i18n';

/** Couleurs des deux sessions : orange pour A, blanc cassé pour B (jamais de vert). */
const COLOR_A = '#FF7138';
const COLOR_B = '#F5F5F5';

type Scope = 'all' | 'both' | 'a' | 'b';
const SCOPES: { value: Scope; label: string }[] = [
  { value: 'all', label: tr('Tout', 'All') },
  { value: 'both', label: tr('Communs', 'Shared') },
  { value: 'a', label: tr('Seulement A', 'Only A') },
  { value: 'b', label: tr('Seulement B', 'Only B') },
];

function inScope(scope: Scope, inA: boolean, inB: boolean): boolean {
  if (scope === 'both') return inA && inB;
  if (scope === 'a') return inA && !inB;
  if (scope === 'b') return inB && !inA;
  return true;
}

/** Écart B − A, signé ; aucun jugement (plus n'est ni mieux ni moins bien). */
function Delta({ a, b, format = fmtNumber }: { a: number | null; b: number | null; format?: (n: number) => string }) {
  if (a === null || b === null) return <span className="text-muted">—</span>;
  const d = b - a;
  if (d === 0) return <span className="text-muted">=</span>;
  return <span className="tabular-nums text-muted">{d > 0 ? '+' : '−'}{format(Math.abs(d))}</span>;
}

function SideDot({ side }: { side: 'A' | 'B' }) {
  return (
    <span className="inline-flex items-center gap-1.5 font-mono text-xs">
      <span className="size-2 rounded-full" style={{ background: side === 'A' ? COLOR_A : COLOR_B }} />
      {side}
    </span>
  );
}

function SessionPicker({ side, value, sessions, onChange }: { side: 'A' | 'B'; value: string; sessions: SessionSummary[]; onChange: (id: string) => void }) {
  return (
    <label className="flex min-w-0 flex-1 items-center gap-2">
      <SideDot side={side} />
      <select className="input min-w-0 flex-1" value={value} onChange={(e) => onChange(e.target.value)} aria-label={`Session ${side}`}>
        {sessions.map((s) => (
          <option key={s.id} value={s.id}>
            {sessionName(s)} · {fmtDate(s.startedAt)}
          </option>
        ))}
      </select>
    </label>
  );
}

function Tally({ t }: { t: CommandTally }) {
  if (!t.runs) return <span className="text-muted">—</span>;
  return (
    <span className="tabular-nums">
      {t.runs}×
      {t.errors > 0 && <span className="text-red"> · {t.errors} {tr('échec', 'failure')}{t.errors > 1 ? 's' : ''}</span>}
      {t.unknown > 0 && <span className="text-muted"> · {t.unknown} {tr('issue inconnue', 'unknown outcome')}</span>}
    </span>
  );
}

export function ComparePage() {
  const { params, navigate } = useRouter();
  const sessions = useApi<SessionSummary[]>('/sessions');
  const list = sessions.data ?? [];
  const aId = params.get('a') ?? list[0]?.id ?? '';
  const bId = params.get('b') ?? list.find((s) => s.id !== aId)?.id ?? '';
  const cmp = useApi<SessionComparison>(aId && bId ? `/compare?a=${enc(aId)}&b=${enc(bId)}` : null);
  const [cmdScope, setCmdScope] = useState<Scope>('all');
  const [fileScope, setFileScope] = useState<Scope>('all');

  const go = (a: string, b: string) => navigate(`/comparer?a=${enc(a)}&b=${enc(b)}`, { replace: true });

  const commands = useMemo(() => (cmp.data?.commands ?? []).filter((c) => inScope(cmdScope, c.a.runs > 0, c.b.runs > 0)), [cmp.data, cmdScope]);
  const files = useMemo(() => (cmp.data?.files ?? []).filter((f) => inScope(fileScope, f.a.length > 0, f.b.length > 0)), [cmp.data, fileScope]);

  if (sessions.error) return <ErrorState message={sessions.error} onRetry={sessions.reload} />;
  if (sessions.loading && !sessions.data) return <Loader />;
  if (list.length < 2)
    return (
      <>
        <PageHeader title={tr('Comparer', 'Compare')} description={tr('Deux sessions côte à côte.', 'Two sessions side by side.')} />
        <EmptyState icon={GitCompareArrows} title={tr('Il faut au moins deux sessions', 'At least two sessions are needed')} description={tr('Importez une autre session pour la comparer à la première.', 'Import another session to compare it with the first one.')} />
      </>
    );

  const d = cmp.data;
  const rows: { label: string; a: ReactNode; b: ReactNode; delta?: ReactNode }[] = d
    ? [
        { label: 'Agent', a: agentLabel(d.a.adapter) ?? '—', b: agentLabel(d.b.adapter) ?? '—' },
        { label: tr('Projet', 'Project'), a: d.a.projectPath ?? tr('Projet inconnu', 'Unknown project'), b: d.b.projectPath ?? tr('Projet inconnu', 'Unknown project') },
        { label: tr('Modèle', 'Model'), a: d.a.model ?? '—', b: d.b.model ?? '—' },
        { label: tr('Version de l’agent', 'Agent version'), a: d.a.agentVersion ?? '—', b: d.b.agentVersion ?? '—' },
        { label: tr('Début', 'Start'), a: fmtDate(d.a.startedAt), b: fmtDate(d.b.startedAt) },
        { label: tr('Durée', 'Duration'), a: fmtDuration(d.a.durationMs), b: fmtDuration(d.b.durationMs), delta: <Delta a={d.a.durationMs} b={d.b.durationMs} format={fmtDuration} /> },
        { label: tr('Événements', 'Events'), a: fmtNumber(d.a.eventsCount), b: fmtNumber(d.b.eventsCount), delta: <Delta a={d.a.eventsCount} b={d.b.eventsCount} /> },
        { label: tr('Commandes', 'Commands'), a: fmtNumber(d.a.commandsCount), b: fmtNumber(d.b.commandsCount), delta: <Delta a={d.a.commandsCount} b={d.b.commandsCount} /> },
        { label: tr('Fichiers', 'Files'), a: fmtNumber(d.a.filesCount), b: fmtNumber(d.b.filesCount), delta: <Delta a={d.a.filesCount} b={d.b.filesCount} /> },
        { label: tr('Erreurs', 'Errors'), a: fmtNumber(d.a.errorsCount), b: fmtNumber(d.b.errorsCount), delta: <Delta a={d.a.errorsCount} b={d.b.errorsCount} /> },
        {
          label: tr('Jetons en entrée', 'Input tokens'),
          a: d.a.tokens ? fmtNumber(d.a.tokens.input) : tr('non enregistrés', 'not recorded'),
          b: d.b.tokens ? fmtNumber(d.b.tokens.input) : tr('non enregistrés', 'not recorded'),
          delta: <Delta a={d.a.tokens?.input ?? null} b={d.b.tokens?.input ?? null} />,
        },
        {
          label: tr('Jetons en sortie', 'Output tokens'),
          a: d.a.tokens ? fmtNumber(d.a.tokens.output) : tr('non enregistrés', 'not recorded'),
          b: d.b.tokens ? fmtNumber(d.b.tokens.output) : tr('non enregistrés', 'not recorded'),
          delta: <Delta a={d.a.tokens?.output ?? null} b={d.b.tokens?.output ?? null} />,
        },
      ]
    : [];
  const maxCat = Math.max(1, ...(d?.categories ?? []).flatMap((c) => [c.a, c.b]));

  return (
    <>
      <PageHeader title={tr('Comparer', 'Compare')} description={tr('Deux sessions côte à côte, à partir des seules données enregistrées.', 'Two sessions side by side, using recorded data only.')} />
      <div className="mb-4 flex flex-col gap-2 md:flex-row md:items-center">
        <SessionPicker side="A" value={aId} sessions={list} onChange={(id) => go(id, bId)} />
        <button className="btn shrink-0 self-center" onClick={() => go(bId, aId)} aria-label={tr('Échanger A et B', 'Swap A and B')} title={tr('Échanger A et B', 'Swap A and B')}>
          <ArrowLeftRight className="size-4" />
        </button>
        <SessionPicker side="B" value={bId} sessions={list} onChange={(id) => go(aId, id)} />
      </div>

      {aId === bId && <p className="mb-4 text-sm text-muted">{tr('Les deux côtés désignent la même session.', 'Both sides are the same session.')}</p>}
      {cmp.error && <ErrorState message={cmp.error} onRetry={cmp.reload} />}
      {!d && !cmp.error && <Loader />}
      {d && (
        <div className="grid gap-4 xl:grid-cols-2">
          <Card title={tr('Résumé', 'Summary')} className="xl:col-span-2">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    <th className="py-2 pr-4 font-normal" />
                    <th className="py-2 pr-4 font-normal">
                      <Link to={timelineUrl(d.a.id)} className="hover:text-fg">
                        <SideDot side="A" /> <span className="ml-1">{sessionName(d.a)}</span>
                      </Link>
                    </th>
                    <th className="py-2 pr-4 font-normal">
                      <Link to={timelineUrl(d.b.id)} className="hover:text-fg">
                        <SideDot side="B" /> <span className="ml-1">{sessionName(d.b)}</span>
                      </Link>
                    </th>
                    <th className="py-2 font-normal">{tr('Écart (B − A)', 'Difference (B − A)')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.label} className="border-t border-line">
                      <td className="py-2 pr-4 text-muted">{r.label}</td>
                      <td className="max-w-xs truncate py-2 pr-4 font-mono text-xs">{r.a}</td>
                      <td className="max-w-xs truncate py-2 pr-4 font-mono text-xs">{r.b}</td>
                      <td className="py-2 font-mono text-xs">{r.delta ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title={tr('Répartition des événements', 'Event breakdown')} className="xl:col-span-2">
            <ul className="space-y-2.5" aria-label={tr('Événements par catégorie', 'Events by category')}>
              {d.categories.map((c) => (
                <li key={c.category} className="grid grid-cols-[11rem_1fr] items-center gap-3 text-xs">
                  <span className="flex items-center gap-2 text-muted">
                    <span className="size-1.5 rounded-full" style={{ background: CATEGORY_STYLES[c.category].color }} />
                    {CATEGORY_STYLES[c.category].label}
                  </span>
                  <span className="space-y-1">
                    {(['a', 'b'] as const).map((side) => (
                      <span key={side} className="flex items-center gap-2">
                        <span className="h-2 rounded-full" style={{ width: `${(c[side] / maxCat) * 100}%`, minWidth: c[side] ? 4 : 0, background: side === 'a' ? COLOR_A : COLOR_B, opacity: side === 'a' ? 1 : 0.7 }} />
                        <span className="tabular-nums text-muted">{c[side]}</span>
                      </span>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </Card>

          <Card title={`${tr('Commandes', 'Commands')} (${fmtNumber(d.commandsTotal)})`} action={<Segmented label={tr('Commandes à afficher', 'Commands to show')} value={cmdScope} options={SCOPES} onChange={setCmdScope} />}>
            {commands.length === 0 ? (
              <p className="text-sm text-muted">{tr('Aucune commande dans cette sélection.', 'No commands in this selection.')}</p>
            ) : (
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-muted">
                    <th className="py-1.5 pr-3 font-normal">{tr('Commande', 'Command')}</th>
                    <th className="py-1.5 pr-3 font-normal"><SideDot side="A" /></th>
                    <th className="py-1.5 font-normal"><SideDot side="B" /></th>
                  </tr>
                </thead>
                <tbody>
                  {commands.map((c) => (
                    <tr key={c.command} className="border-t border-line align-top">
                      <td className="max-w-[18rem] break-all py-1.5 pr-3 font-mono" title={c.command}>{c.command}</td>
                      <td className="whitespace-nowrap py-1.5 pr-3"><Tally t={c.a} /></td>
                      <td className="whitespace-nowrap py-1.5"><Tally t={c.b} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {d.commandsTotal > d.commands.length && <p className="mt-2 text-xs text-muted">{tr(`Liste limitée aux ${d.commands.length} premières commandes.`, `List limited to the first ${d.commands.length} commands.`)}</p>}
          </Card>

          <Card title={`${tr('Fichiers', 'Files')} (${fmtNumber(d.filesTotal)})`} action={<Segmented label={tr('Fichiers à afficher', 'Files to show')} value={fileScope} options={SCOPES} onChange={setFileScope} />}>
            {files.length === 0 ? (
              <p className="text-sm text-muted">{tr('Aucun fichier dans cette sélection.', 'No files in this selection.')}</p>
            ) : (
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-muted">
                    <th className="py-1.5 pr-3 font-normal">{tr('Chemin', 'Path')}</th>
                    <th className="py-1.5 pr-3 font-normal"><SideDot side="A" /></th>
                    <th className="py-1.5 font-normal"><SideDot side="B" /></th>
                  </tr>
                </thead>
                <tbody>
                  {files.map((f) => (
                    <tr key={f.path} className="border-t border-line align-top">
                      <td className="max-w-[18rem] break-all py-1.5 pr-3 font-mono" title={f.path}>{f.path}</td>
                      <td className="py-1.5 pr-3">{f.a.length ? <span className="flex flex-wrap gap-1">{f.a.map((op) => <OpBadge key={op} op={op} />)}</span> : <span className="text-muted">—</span>}</td>
                      <td className="py-1.5">{f.b.length ? <span className="flex flex-wrap gap-1">{f.b.map((op) => <OpBadge key={op} op={op} />)}</span> : <span className="text-muted">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {d.filesTotal > d.files.length && <p className="mt-2 text-xs text-muted">{tr(`Liste limitée aux ${d.files.length} premiers fichiers.`, `List limited to the first ${d.files.length} files.`)}</p>}
            <p className="mt-3 text-xs text-muted">{tr('Chemins rapprochés relativement au dossier de chaque projet quand il est connu.', 'Paths are matched relative to each project folder when it is known.')}</p>
          </Card>
        </div>
      )}
    </>
  );
}
