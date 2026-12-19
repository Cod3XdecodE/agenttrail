import { Activity, AlertTriangle, Clock, Layers, Percent } from 'lucide-react';
import { useState } from 'react';
import { PERIOD_LABELS, type AnalyticsStats, type Period } from '../../../shared/types';
import { CategoryDonut, DailyAreaChart, RankList, StackedBarChart } from '../components/charts';
import { Card, ErrorState, Loader, PageHeader, Segmented, StatCard } from '../components/ui';
import { useApi } from '../hooks/useApi';
import { CHART } from '../lib/categories';
import { fmtDay, fmtDuration, fmtNumber, shortPath } from '../lib/format';
import { timelineUrl, useRouter } from '../lib/router';

export function AnalyticsPage() {
  const [period, setPeriod] = useState<Period>('7d');
  const { data, loading, error, reload } = useApi<AnalyticsStats>(`/stats/analytics?period=${period}`);
  const { navigate } = useRouter();

  return (
    <>
      <PageHeader
        title="Analyses"
        description="Tendances calculées par SQLite sur les événements horodatés de la période choisie."
        actions={<Segmented label="Période" value={period} onChange={setPeriod} options={(Object.keys(PERIOD_LABELS) as Period[]).map((p) => ({ value: p, label: PERIOD_LABELS[p] }))} />}
      />
      {error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !data ? (
        <Loader />
      ) : (
        <div className={loading ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <StatCard label="Sessions actives" value={fmtNumber(data.sessions)} icon={Layers} accent />
            <StatCard label="Événements" value={fmtNumber(data.events)} icon={Activity} />
            <StatCard label="Erreurs" value={fmtNumber(data.errors)} icon={AlertTriangle} />
            <StatCard label="Taux d’erreur" value={data.errorRate === null ? '—' : `${(data.errorRate * 100).toFixed(1)} %`} icon={Percent} hint="erreurs / événements" />
            <StatCard label="Durée moyenne" value={fmtDuration(data.avgDurationMs)} icon={Clock} hint="sessions terminées sur la période" />
          </div>

          <div className="mt-4 grid gap-4 xl:grid-cols-2">
            <Card title="Activité quotidienne">
              <DailyAreaChart
                data={data.dailyActivity}
                series={[
                  { key: 'events', label: 'Événements', color: CHART.orange },
                  { key: 'sessions', label: 'Sessions', color: CHART.red },
                ]}
              />
            </Card>
            <Card title="Fréquence des erreurs">
              <StackedBarChart data={data.errorsByDay} xKey="day" xFormatter={fmtDay} series={[{ key: 'errors', label: 'Erreurs', color: CHART.red }]} />
            </Card>
            <Card title="Sessions les plus actives">
              <RankList items={data.topSessions.map((s) => ({ label: s.label, value: s.events }))} onSelect={(i) => navigate(timelineUrl(data.topSessions[i]!.sessionId))} />
            </Card>
            <Card title="Fichiers les plus modifiés">
              <RankList items={data.topFiles.map((f) => ({ label: shortPath(f.path, 3), title: f.path, value: f.count, mono: true }))} empty="Aucune activité de fichier sur cette période." />
            </Card>
            <Card title="Commandes les plus fréquentes">
              <RankList items={data.topCommands.map((c) => ({ label: c.command, value: c.count, mono: true }))} empty="Aucune commande sur cette période." />
              <p className="mt-3 text-[11px] text-muted">Regroupement par programme appelé (et sous-commande pour git, npm, docker…).</p>
            </Card>
            <Card title="Répartition des événements">
              <CategoryDonut data={data.categoryBreakdown} />
            </Card>
          </div>
          <p className="mt-4 text-xs text-muted">
            Les coûts et les jetons ne sont pas estimés. Les durées reposent uniquement sur les horodatages présents dans les historiques.
          </p>
        </div>
      )}
    </>
  );
}
