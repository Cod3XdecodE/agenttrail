import { Activity, AlertTriangle, Clock, Layers, Percent } from 'lucide-react';
import { useState } from 'react';
import { PERIOD_LABELS as PERIOD_LABELS_FR, type AnalyticsStats, type Period } from '../../../shared/types';
import { CategoryDonut, DailyAreaChart, RankList, StackedBarChart } from '../components/charts';
import { Card, ErrorState, Loader, PageHeader, Segmented, StatCard } from '../components/ui';
import { useApi } from '../hooks/useApi';
import { CHART } from '../lib/categories';
import { fmtDay, fmtDuration, fmtNumber, shortPath } from '../lib/format';
import { timelineUrl, useRouter } from '../lib/router';
import { lang, tr } from '../lib/i18n';
import { PERIOD_LABELS_EN } from '../../../shared/i18n';

const PERIOD_LABELS = lang === 'fr' ? PERIOD_LABELS_FR : PERIOD_LABELS_EN;

export function AnalyticsPage() {
  const [period, setPeriod] = useState<Period>('7d');
  const { data, loading, error, reload } = useApi<AnalyticsStats>(`/stats/analytics?period=${period}`);
  const { navigate } = useRouter();

  return (
    <>
      <PageHeader
        title={tr('Analyses', 'Analytics')}
        description={tr('Tendances calculées par SQLite sur les événements horodatés de la période choisie.', 'Trends computed from timestamped events in the selected period.')}
        actions={<Segmented label={tr('Période', 'Period')} value={period} onChange={setPeriod} options={(Object.keys(PERIOD_LABELS) as Period[]).map((p) => ({ value: p, label: PERIOD_LABELS[p] }))} />}
      />
      {error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !data ? (
        <Loader />
      ) : (
        <div className={loading ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <StatCard label={tr('Sessions actives', 'Active sessions')} value={fmtNumber(data.sessions)} icon={Layers} accent />
            <StatCard label={tr('Événements', 'Events')} value={fmtNumber(data.events)} icon={Activity} />
            <StatCard label={tr('Erreurs', 'Errors')} value={fmtNumber(data.errors)} icon={AlertTriangle} />
            <StatCard label={tr('Taux d’erreur', 'Error rate')} value={data.errorRate === null ? '—' : `${(data.errorRate * 100).toFixed(1)}${tr(' %', '%')}`} icon={Percent} hint={tr('erreurs / événements', 'errors / events')} />
            <StatCard label={tr('Durée moyenne', 'Average duration')} value={fmtDuration(data.avgDurationMs)} icon={Clock} hint={tr('sessions terminées sur la période', 'sessions that ended in this period')} />
          </div>

          <div className="mt-4 grid gap-4 xl:grid-cols-2">
            <Card title={tr('Activité quotidienne', 'Daily activity')}>
              <DailyAreaChart
                data={data.dailyActivity}
                series={[
                  { key: 'events', label: tr('Événements', 'Events'), color: CHART.orange },
                  { key: 'sessions', label: 'Sessions', color: CHART.red },
                ]}
              />
            </Card>
            <Card title={tr('Fréquence des erreurs', 'Error frequency')}>
              <StackedBarChart data={data.errorsByDay} xKey="day" xFormatter={fmtDay} series={[{ key: 'errors', label: tr('Erreurs', 'Errors'), color: CHART.red }]} />
            </Card>
            <Card title={tr('Sessions les plus actives', 'Most active sessions')}>
              <RankList items={data.topSessions.map((s) => ({ label: s.label, value: s.events }))} onSelect={(i) => navigate(timelineUrl(data.topSessions[i]!.sessionId))} />
            </Card>
            <Card title={tr('Fichiers les plus modifiés', 'Most edited files')}>
              <RankList items={data.topFiles.map((f) => ({ label: shortPath(f.path, 3), title: f.path, value: f.count, mono: true }))} empty={tr('Aucune activité de fichier sur cette période.', 'No file activity in this period.')} />
            </Card>
            <Card title={tr('Commandes les plus fréquentes', 'Most frequent commands')}>
              <RankList items={data.topCommands.map((c) => ({ label: c.command, value: c.count, mono: true }))} empty={tr('Aucune commande sur cette période.', 'No commands in this period.')} />
              <p className="mt-3 text-[11px] text-muted">{tr('Regroupement par programme appelé (et sous-commande pour git, npm, docker…).', 'Grouped by program (and subcommand for git, npm, docker…).')}</p>
            </Card>
            <Card title={tr('Répartition des événements', 'Event breakdown')}>
              <CategoryDonut data={data.categoryBreakdown} />
            </Card>
          </div>
          <p className="mt-4 text-xs text-muted">
            {tr('Les coûts et les jetons ne sont pas estimés. Les durées reposent uniquement sur les horodatages présents dans les historiques.', 'Costs and tokens are never estimated. Durations rely only on timestamps found in the histories.')}
          </p>
        </div>
      )}
    </>
  );
}
