import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { EventCategory } from '../../../shared/types';
import { CATEGORY_STYLES, CHART } from '../lib/categories';
import { fmtDay, fmtNumber } from '../lib/format';
import { tr } from '../lib/i18n';

const tooltipStyle = {
  contentStyle: { background: '#111111', border: '1px solid #292929', borderRadius: 10, fontSize: 12, color: '#F5F5F5' },
  labelStyle: { color: '#929292', marginBottom: 4 },
  itemStyle: { color: '#F5F5F5', padding: 0 },
  cursor: { fill: 'rgba(255,113,56,0.06)', stroke: '#292929' },
};

const axisProps = {
  stroke: CHART.axis,
  tick: { fill: CHART.axis, fontSize: 11 },
  tickLine: false,
  axisLine: false,
} as const;

function NoData() {
  return <div className="flex h-full items-center justify-center text-sm text-muted">{tr('Pas encore de données sur cette période.', 'No data for this period yet.')}</div>;
}

export interface SeriesDef {
  key: string;
  label: string;
  color: string;
}

export function DailyAreaChart({ data, series, height = 220 }: { data: Record<string, unknown>[]; series: SeriesDef[]; height?: number }) {
  return (
    <div style={{ height }} role="img" aria-label={tr(`Graphique : ${series.map((s) => s.label).join(', ')} par jour`, `Chart: ${series.map((s) => s.label).join(', ')} per day`)}>
      {data.length === 0 ? (
        <NoData />
      ) : (
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 6, right: 6, left: -18, bottom: 0 }}>
            <defs>
              {series.map((s) => (
                <linearGradient key={s.key} id={`grad-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={s.color} stopOpacity={0.35} />
                  <stop offset="100%" stopColor={s.color} stopOpacity={0} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid stroke={CHART.grid} vertical={false} />
            <XAxis dataKey="day" tickFormatter={fmtDay} {...axisProps} minTickGap={24} />
            <YAxis allowDecimals={false} {...axisProps} width={44} />
            <Tooltip {...tooltipStyle} labelFormatter={(d) => fmtDay(String(d))} formatter={(v, n) => [fmtNumber(Number(v)), series.find((s) => s.key === n)?.label ?? n]} />
            {series.map((s) => (
              <Area key={s.key} type="monotone" dataKey={s.key} stroke={s.color} strokeWidth={2} fill={`url(#grad-${s.key})`} isAnimationActive={false} />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}

export function StackedBarChart({ data, xKey, series, height = 220, xFormatter }: { data: Record<string, unknown>[]; xKey: string; series: SeriesDef[]; height?: number; xFormatter?: (v: string) => string }) {
  return (
    <div style={{ height }} role="img" aria-label={`${tr('Graphique en barres :', 'Bar chart:')} ${series.map((s) => s.label).join(', ')}`}>
      {data.length === 0 ? (
        <NoData />
      ) : (
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 6, right: 6, left: -18, bottom: 0 }}>
            <CartesianGrid stroke={CHART.grid} vertical={false} />
            <XAxis dataKey={xKey} tickFormatter={xFormatter} {...axisProps} minTickGap={8} interval="preserveStartEnd" />
            <YAxis allowDecimals={false} {...axisProps} width={44} />
            <Tooltip {...tooltipStyle} labelFormatter={(l) => (xFormatter ? xFormatter(String(l)) : String(l))} formatter={(v, n) => [fmtNumber(Number(v)), series.find((s) => s.key === n)?.label ?? n]} />
            {series.map((s, i) => (
              <Bar key={s.key} dataKey={s.key} stackId="a" fill={s.color} radius={i === series.length - 1 ? [4, 4, 0, 0] : 0} maxBarSize={34} isAnimationActive={false} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}

export function CategoryDonut({ data, height = 220 }: { data: { category: EventCategory; count: number }[]; height?: number }) {
  const total = data.reduce((n, d) => n + d.count, 0);
  if (total === 0) return <div style={{ height }}><NoData /></div>;
  return (
    <div className="grid items-center gap-4 sm:grid-cols-[minmax(0,180px)_1fr]">
      <div style={{ height: Math.min(height, 180) }} role="img" aria-label={tr('Répartition des événements par catégorie', 'Events by category')}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="count" nameKey="category" innerRadius="62%" outerRadius="95%" paddingAngle={1.5} stroke="none" isAnimationActive={false}>
              {data.map((d) => (
                <Cell key={d.category} fill={CATEGORY_STYLES[d.category]?.color ?? CHART.muted} />
              ))}
            </Pie>
            <Tooltip {...tooltipStyle} formatter={(v, n) => [fmtNumber(Number(v)), CATEGORY_STYLES[n as EventCategory]?.label ?? n]} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="space-y-1.5 text-xs">
        {data.map((d) => (
          <li key={d.category} className="flex items-center gap-2">
            <span className="size-2 shrink-0 rounded-full" style={{ background: CATEGORY_STYLES[d.category]?.color }} />
            <span className="flex-1 truncate text-muted">{CATEGORY_STYLES[d.category]?.label ?? d.category}</span>
            <span className="tabular-nums">{fmtNumber(d.count)}</span>
            <span className="w-10 text-right tabular-nums text-muted">{((d.count / total) * 100).toFixed(0)}{tr(' %', '%')}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Classement horizontal (barres CSS, plus lisible que Recharts pour des libellés longs). */
export function RankList({ items, empty = tr('Aucune donnée.', 'No data.'), onSelect }: { items: { label: string; value: number; title?: string; mono?: boolean }[]; empty?: string; onSelect?: (index: number) => void }) {
  if (items.length === 0) return <p className="py-6 text-center text-sm text-muted">{empty}</p>;
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <ol className="space-y-2.5">
      {items.map((item, i) => {
        const content = (
          <>
            <div className="mb-1 flex items-center justify-between gap-3 text-xs">
              <span className={`truncate ${item.mono ? 'font-mono' : ''}`} title={item.title ?? item.label}>
                {item.label}
              </span>
              <span className="shrink-0 tabular-nums text-muted">{fmtNumber(item.value)}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-bg-2">
              <div className="h-full rounded-full bg-gradient-to-r from-red to-orange" style={{ width: `${(item.value / max) * 100}%` }} />
            </div>
          </>
        );
        return (
          <li key={`${item.label}-${i}`}>
            {onSelect ? (
              <button className="block w-full rounded-md text-left hover:opacity-80" onClick={() => onSelect(i)}>
                {content}
              </button>
            ) : (
              content
            )}
          </li>
        );
      })}
    </ol>
  );
}
