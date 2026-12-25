import { AlertTriangle, CheckCircle2, Clock, FileCode2, FlaskConical, Layers, TerminalSquare, Upload } from 'lucide-react';
import type { OverviewStats } from '../../../shared/types';
import { CategoryDonut, DailyAreaChart, StackedBarChart } from '../components/charts';
import { Card, CategoryBadge, EmptyState, ErrorState, PageHeader, Skeleton, StatCard } from '../components/ui';
import { useApi } from '../hooks/useApi';
import { CHART, CATEGORY_STYLES } from '../lib/categories';
import { fmtDay, fmtDuration, fmtNumber, fmtRelative } from '../lib/format';
import { Link, timelineUrl } from '../lib/router';
import { DemoActions } from './DemoActions';
import { tr } from '../lib/i18n';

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
        <PageHeader title={tr("Vue d'ensemble", 'Overview')} description={tr('Comprends tout ce que fait ton agent IA.', 'Understand everything your AI agent does.')} />
        <EmptyState
          icon={Layers}
          title={tr('Aucune session pour l’instant', 'No sessions yet')}
          description={tr('Importez un historique Claude Code ou Codex CLI (.jsonl) ou laissez AgentTrail détecter vos sessions locales. Vous pouvez aussi charger des données de démonstration fictives.', 'Import a Claude Code, Codex CLI or Aider history, or let AgentTrail detect your local sessions. You can also load fictional demo data.')}
          action={
            <>
              <button className="btn-primary" onClick={onImport}>
                <Upload className="size-4" aria-hidden /> {tr('Importer des sessions', 'Import sessions')}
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
        title={tr("Vue d'ensemble", 'Overview')}
        description={tr('Statistiques calculées à partir des sessions importées dans votre base locale.', 'Statistics computed from the sessions imported into your local database.')}
        actions={<DemoActions hasDemo={data.hasDemo} />}
      />

      {data.hasDemo && (
        <div className="mb-5 flex items-center gap-2 rounded-xl border border-orange/30 bg-orange/5 px-4 py-2.5 text-sm">
          <FlaskConical className="size-4 text-orange" aria-hidden />
          <span>{tr('Des données de démonstration', 'Demo data (')}{tr(' ', '')}<strong className="font-medium">{tr('fictives', 'fictional')}</strong>{tr(' sont chargées et incluses dans ces statistiques.', ') is loaded and included in these statistics.')}</span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Sessions" value={fmtNumber(data.sessions)} icon={Layers} accent />
        <StatCard label={tr('Commandes exécutées', 'Commands run')} value={fmtNumber(data.commands)} icon={TerminalSquare} />
        <StatCard label={tr('Fichiers modifiés', 'Files changed')} value={fmtNumber(data.filesModified)} icon={FileCode2} hint={tr('chemins distincts', 'distinct paths')} />
        <StatCard label={tr('Erreurs', 'Errors')} value={fmtNumber(data.errors)} icon={AlertTriangle} />
        <StatCard label={tr('Opérations réussies', 'Successful operations')} value={fmtNumber(data.successes)} icon={CheckCircle2} />
        <StatCard label={tr('Durée moyenne', 'Average duration')} value={fmtDuration(data.avgDurationMs)} icon={Clock} hint={tr('du 1er au dernier événement', 'from first to last event')} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card title={tr('Activité des sessions', 'Session activity')} className="xl:col-span-2">
          <DailyAreaChart
            data={data.activityByDay}
            series={[
              { key: 'events', label: tr('Événements', 'Events'), color: CHART.orange },
              { key: 'sessions', label: tr('Sessions actives', 'Active sessions'), color: CHART.red },
            ]}
          />
        </Card>
        <Card title={tr('Répartition des événements', 'Event breakdown')}>
          <CategoryDonut data={data.categoryBreakdown} />
        </Card>
        <Card title={tr('Commandes par session', 'Commands per session')} className="xl:col-span-1">
          <StackedBarChart data={data.commandsBySession} xKey="label" xFormatter={(l) => (l.length > 14 ? `${l.slice(0, 13)}…` : l)} series={[{ key: 'commands', label: tr('Commandes', 'Commands'), color: CHART.orange }]} />
        </Card>
        <Card title={tr('Modifications de fichiers', 'File changes')} className="xl:col-span-2">
          <StackedBarChart
            data={data.fileChangesByDay}
            xKey="day"
            xFormatter={fmtDay}
            series={[
              { key: 'create', label: tr('Créés', 'Created'), color: CATEGORY_STYLES.file_create.color },
              { key: 'edit', label: tr('Modifiés', 'Edited'), color: CATEGORY_STYLES.file_edit.color },
              { key: 'delete', label: tr('Supprimés', 'Deleted'), color: CATEGORY_STYLES.file_delete.color },
            ]}
          />
        </Card>
      </div>

      <Card title={tr('Activité récente', 'Recent activity')} className="mt-4" action={<Link to="/chronologie" className="btn-ghost text-xs">{tr('Ouvrir la chronologie', 'Open timeline')}</Link>}>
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
