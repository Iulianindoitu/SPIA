import { CartesianGrid, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useTranslation } from 'react-i18next'

import type { DashboardData } from '../../lib/api'
import { bucketLabel, bucketTime, LINE_STAGES, VERDICT_FILL, VERDICTS } from './series'

// Loaded on demand (DashboardScreen): Recharts is the largest library of the interface.

const TICK = { fill: 'var(--muted)', fontSize: 11 }
const reduceMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

/** Mean latency of each stage over time. The scale is logarithmic, because the rules take a
 *  fraction of a millisecond and a model takes tens or thousands. */
export function LatencyChart({ data }: { data: DashboardData }) {
  const { t, i18n } = useTranslation()
  const fmt = (v: number) => v.toLocaleString(i18n.language, { maximumFractionDigits: v < 1 ? 3 : 1 })
  const rows = data.stage_timeline.map((b) => ({
    at: bucketTime(b.start, data.bucket),
    ...Object.fromEntries(Object.entries(b.ms).map(([k, v]) => [k, Math.max(v, 0.001)])), // a log scale has no zero
  }))
  const label = (at: number) => bucketLabel(at, data.bucket, i18n.language)
  const stages = LINE_STAGES.filter((s) => data.stage_timeline.some((b) => b.ms[s.id] !== undefined))
  return (
    <>
      <div className="h-56" aria-hidden>
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 600, height: 224 }}>
          <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }} accessibilityLayer={false}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis
              dataKey="at"
              type="number"
              domain={['dataMin', 'dataMax']}
              ticks={rows.filter((_, i) => i % Math.ceil(rows.length / 7) === 0).map((r) => r.at)}
              tickFormatter={label}
              tick={TICK}
              tickLine={false}
              axisLine={{ stroke: 'var(--border)' }}
              padding={{ left: 12, right: 12 }}
            />
            <YAxis
              scale="log"
              domain={['auto', 'auto']}
              tickFormatter={fmt}
              tick={TICK}
              tickLine={false}
              axisLine={false}
              width={52}
              unit=" ms"
            />
            <Tooltip
              isAnimationActive={false}
              labelFormatter={(at) => label(Number(at))}
              formatter={(v, name) => [`${fmt(Number(v))} ms`, t(`dashboard.stage_${String(name)}`)]}
              contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }}
              itemStyle={{ color: 'var(--text)', padding: 0 }}
            />
            {stages.map((s) => (
              <Line
                key={s.id}
                dataKey={s.id}
                stroke={s.color}
                strokeWidth={2}
                dot={{ r: 4, fill: s.color, stroke: 'var(--surface)', strokeWidth: 2 }}
                connectNulls
                isAnimationActive={!reduceMotion()}
                animationDuration={400}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label={t('dashboard.legend')}>
        {stages.map((s) => (
          <li key={s.id} className="flex items-center gap-1.5">
            <span aria-hidden className="h-0.5 w-4 rounded-full" style={{ background: s.color }} />
            {t(`dashboard.stage_${s.id}`)}
          </li>
        ))}
      </ul>
    </>
  )
}

/** Share of each decision; the counts next to it carry the exact values. */
export function VerdictDonut({ data }: { data: DashboardData }) {
  const { t, i18n } = useTranslation()
  const slices = VERDICTS.map((v) => ({ v, n: data.by_verdict[v] ?? 0, fill: VERDICT_FILL[v] })).filter((s) => s.n > 0)
  return (
    <div className="flex flex-wrap items-center justify-center gap-4">
      <div className="relative size-40 shrink-0" aria-hidden>
        <PieChart width={160} height={160} accessibilityLayer={false}>
          <Pie
            data={slices}
            dataKey="n"
            nameKey="v"
            rootTabIndex={-1} // the list next to it has the values
            innerRadius={52}
            outerRadius={76}
            startAngle={90}
            endAngle={-270}
            stroke="var(--surface)"
            strokeWidth={2}
            isAnimationActive={!reduceMotion()}
            animationDuration={400}
          />
        </PieChart>
        <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
          <span className="text-xl font-semibold">{data.requests.toLocaleString(i18n.language)}</span>
          <span className="text-[11px] text-muted">{t('dashboard.decisions')}</span>
        </div>
      </div>
      <ul className="min-w-36 flex-1 space-y-1.5 text-xs" aria-label={t('dashboard.legend')}>
        {slices.map((s) => (
          <li key={s.v} className="flex items-center gap-2">
            <span aria-hidden className="size-2.5 rounded-sm" style={{ background: s.fill }} />
            <span>
              {s.v} <span className="text-muted">{t(`verdict.${s.v}`)}</span>
            </span>
            <span className="ml-auto tabular-nums">
              {s.n} · {((100 * s.n) / data.requests).toLocaleString(i18n.language, { maximumFractionDigits: 1 })} %
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
