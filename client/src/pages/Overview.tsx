import { AlertTriangle, CheckCircle2, Clock, FileCode2, FlaskConical, Layers, TerminalSquare, Upload } from 'lucide-react';
import type { OverviewStats } from '../../../shared/types';
import { CategoryDonut, DailyAreaChart, StackedBarChart } from '../components/charts';
import { Card, CategoryBadge, EmptyState, ErrorState, PageHeader, Skeleton, StatCard } from '../components/ui';
import { useApi } from '../hooks/useApi';
import { CHART, CATEGORY_STYLES } from '../lib/categories';
import { fmtDay, fmtDuration, fmtNumber, fmtRelative } from '../lib/format';
import { Link, timelineUrl } from '../lib/router';
import { DemoActions } from './DemoActions';

export function OverviewPage({ onImport }: { onImport: () => void }) {
  const { data, loading, error, reload } = useApi<OverviewStats>('/stats/overview');

  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading && !data)
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
        <Skeleton className="h-72" />
      </div>
    );
  if (!data) return null;

  if (data.sessions === 0)
    return (
      <>
        <PageHeader title="Vue d'ensemble" description="Comprends tout ce que fait ton agent IA." />
        <EmptyState
          icon={Layers}
          title="Aucune session pour l’instant"
          description="Importez un historique Claude Code ou Codex CLI (.jsonl) ou laissez AgentTrail détecter vos sessions locales. Vous pouvez aussi charger des données de démonstration fictives."
          action={
            <>
              <button className="btn-primary" onClick={onImport}>
                <Upload className="size-4" aria-hidden /> Importer des sessions
              </button>
              <DemoActions hasDemo={false} />
            </>
          }
        />
      </>
    );

  return (
    <>
      <PageHeader
        title="Vue d'ensemble"
        description="Statistiques calculées à partir des sessions importées dans votre base locale."
        actions={<DemoActions hasDemo={data.hasDemo} />}
      />

      {data.hasDemo && (
        <div className="mb-5 flex items-center gap-2 rounded-xl border border-orange/30 bg-orange/5 px-4 py-2.5 text-sm">
          <FlaskConical className="size-4 text-orange" aria-hidden />
          Des données de démonstration <strong className="font-medium">fictives</strong> sont chargées et incluses dans ces statistiques.
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Sessions" value={fmtNumber(data.sessions)} icon={Layers} accent />
        <StatCard label="Commandes exécutées" value={fmtNumber(data.commands)} icon={TerminalSquare} />
        <StatCard label="Fichiers modifiés" value={fmtNumber(data.filesModified)} icon={FileCode2} hint="chemins distincts" />
        <StatCard label="Erreurs" value={fmtNumber(data.errors)} icon={AlertTriangle} />
        <StatCard label="Opérations réussies" value={fmtNumber(data.successes)} icon={CheckCircle2} />
        <StatCard label="Durée moyenne" value={fmtDuration(data.avgDurationMs)} icon={Clock} hint="du 1er au dernier événement" />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card title="Activité des sessions" className="xl:col-span-2">
          <DailyAreaChart
            data={data.activityByDay}
            series={[
              { key: 'events', label: 'Événements', color: CHART.orange },
              { key: 'sessions', label: 'Sessions actives', color: CHART.red },
            ]}
          />
        </Card>
        <Card title="Répartition des événements">
          <CategoryDonut data={data.categoryBreakdown} />
        </Card>
        <Card title="Commandes par session" className="xl:col-span-1">
          <StackedBarChart data={data.commandsBySession} xKey="label" xFormatter={(l) => (l.length > 14 ? `${l.slice(0, 13)}…` : l)} series={[{ key: 'commands', label: 'Commandes', color: CHART.orange }]} />
        </Card>
        <Card title="Modifications de fichiers" className="xl:col-span-2">
          <StackedBarChart
            data={data.fileChangesByDay}
            xKey="day"
            xFormatter={fmtDay}
            series={[
              { key: 'create', label: 'Créés', color: CATEGORY_STYLES.file_create.color },
              { key: 'edit', label: 'Modifiés', color: CATEGORY_STYLES.file_edit.color },
              { key: 'delete', label: 'Supprimés', color: CATEGORY_STYLES.file_delete.color },
            ]}
          />
        </Card>
      </div>

      <Card title="Activité récente" className="mt-4" action={<Link to="/chronologie" className="btn-ghost text-xs">Ouvrir la chronologie</Link>}>
        <ul className="divide-y divide-line-soft">
          {data.recentEvents.map((e) => (
            <li key={e.id}>
              <Link to={timelineUrl(e.sessionId, e.id)} className="flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-bg-2">
                <CategoryBadge category={e.category} />
                <span className={`min-w-0 flex-1 truncate text-sm ${e.category === 'command' ? 'font-mono text-xs' : ''}`}>{e.summary}</span>
                <span className="hidden max-w-48 truncate text-xs text-muted md:block">{e.sessionTitle}</span>
                <span className="shrink-0 text-xs text-muted">{fmtRelative(e.timestamp)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
