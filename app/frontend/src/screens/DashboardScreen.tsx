import { ArrowDown, ArrowUp, ChartColumn, Flag, Minus } from 'lucide-react'
import { lazy, type ReactNode, Suspense, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { bucketLabel, bucketTime, LINE_STAGES, VERDICTS } from '../components/dashboard/series'
import { PdfButton } from '../components/PdfButton'
import { EmptyState } from '../components/ui/EmptyState'
import { useCountUp } from '../hooks/useCountUp'
import { usePolling } from '../hooks/usePolling'
import { api, type DashboardData, type DashboardPeriod } from '../lib/api'

const LatencyChart = lazy(() => import('../components/dashboard/Charts').then((m) => ({ default: m.LatencyChart })))
const VerdictDonut = lazy(() => import('../components/dashboard/Charts').then((m) => ({ default: m.VerdictDonut })))

const PERIODS: DashboardPeriod[] = ['24h', '7d', '30d', 'all']
// Stack order, bottom to top. ERROR joins BLOCK as "stopped" (fail-closed); the table and
// the tooltip still show it apart. Fills validated with the dataviz script (both modes).
const GROUPS = [
  { key: 'allow', verdicts: ['ALLOW'], color: 'var(--viz-allow)' },
  { key: 'warn', verdicts: ['WARN'], color: 'var(--viz-warn)' },
  { key: 'review', verdicts: ['REVIEW'], color: 'var(--viz-review)' },
  { key: 'stop', verdicts: ['BLOCK', 'ERROR'], color: 'var(--viz-stop)' },
] as const
const PLOT_H = 160

/** Dashboard (RF27): requests per decision, block rate, latency per detector, for a period;
 *  "Date insuficiente" when there is nothing to show. */
export function DashboardScreen() {
  const { t, i18n } = useTranslation()
  const [period, setPeriod] = useState<DashboardPeriod>('7d')
  const [agent, setAgent] = useState('')
  const [agents, setAgents] = useState<string[]>([])

  return (
    <section className="mx-auto max-w-(--content-width) space-y-6 p-(--space-6)">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-muted">{t('dashboard.intro')}</p>
        </div>
        {/* Filters in one row above the charts. */}
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <div className="flex gap-1 rounded-md border border-border p-0.5" role="radiogroup" aria-label={t('dashboard.period')}>
            {PERIODS.map((p) => (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={period === p}
                onClick={() => setPeriod(p)}
                className={`ui-interactive rounded px-2.5 py-1 ${period === p ? 'bg-accent text-accent-text' : 'hover:bg-surface-2'}`}
              >
                {t(`dashboard.period_${p}`)}
              </button>
            ))}
          </div>
          <select
            value={agent}
            onChange={(e) => setAgent(e.target.value)}
            aria-label={t('dashboard.agent')}
            className="rounded-md border border-border bg-surface px-2 py-1.5"
          >
            <option value="">{t('dashboard.allAgents')}</option>
            {agents.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          <PdfButton
            kind="dashboard"
            build={async (r) => {
              const data = await api.dashboard(period, agent || undefined)
              return r.dashboardReport(data, agent, t, i18n.language, (start) => bucketLabel(bucketTime(start, data.bucket), data.bucket, i18n.language))
            }}
          />
        </div>
      </header>
      <Loader key={`${period}|${agent}`} period={period} agent={agent} onAgents={setAgents} />
    </section>
  )
}

/** Keyed by the filters, so a new period or agent loads at once (no stale numbers shown). */
function Loader(props: { period: DashboardPeriod; agent: string; onAgents: (a: string[]) => void }) {
  const { period, agent, onAgents } = props
  const { data } = usePolling(() => api.dashboard(period, agent || undefined), 5000, 'log')
  const names = data ? Object.keys(data.agents).sort().join('|') : ''
  useEffect(() => {
    if (names && !agent) onAgents(names.split('|'))
  }, [names, agent, onAgents])
  return data ? <Body data={data} /> : <DashboardSkeleton />
}

function DashboardSkeleton() {
  const { t } = useTranslation()
  return (
    <div role="status" aria-label={t('ui.loading')} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skeleton h-24" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="skeleton h-72 lg:col-span-2" />
        <div className="skeleton h-72" />
      </div>
      <div className="skeleton h-56" />
    </div>
  )
}

function AnimatedNumber({ n, fmt }: { n: number; fmt: (v: number) => string }) {
  return <>{fmt(useCountUp(n))}</>
}

/** Change against the period before. `lowerIsBetter` colours it; without it the change is
 *  neither good nor bad (more requests, or more blocked ones, may be either). */
function Delta({ text, sign, lowerIsBetter = false }: { text: string; sign: number; lowerIsBetter?: boolean }) {
  const { t } = useTranslation()
  const Icon = sign > 0 ? ArrowUp : sign < 0 ? ArrowDown : Minus
  const tone = !lowerIsBetter || sign === 0 ? 'text-muted' : sign < 0 ? 'text-ok' : 'text-danger'
  return (
    <div className={`mt-1 flex items-center gap-1 text-xs ${tone}`}>
      <Icon aria-hidden size={12} />
      {t('dashboard.delta', { value: text })}
    </div>
  )
}

function Tile({ label, value, sub, delta }: { label: string; value: ReactNode | null; sub?: string; delta?: ReactNode }) {
  const { t } = useTranslation()
  return (
    <div className="card card-hover stat-tile min-w-0 p-4">
      <div className="text-xs text-muted">{label}</div>
      {value === null ? (
        <div className="mt-1 text-sm font-medium text-muted">{t('dashboard.insufficient')}</div>
      ) : (
        <div className="mt-1 text-2xl font-semibold">{value}</div>
      )}
      {sub && value !== null && <div className="mt-0.5 text-xs text-muted">{sub}</div>}
      {value !== null && delta}
    </div>
  )
}

/** CM-06: how many decisions the user marked as wrong, and their export for the lab. */
function FeedbackRow({ fp, missed }: { fp: number; missed: number }) {
  const { t } = useTranslation()
  const [message, setMessage] = useState<string | null>(null)
  if (fp + missed === 0) return null
  const exportScenarios = async () => {
    try {
      const r = await api.exportFeedback()
      setMessage(t('feedback.exported', { count: r.count, path: r.path, skipped: r.skipped }))
    } catch {
      setMessage(t('errors.generic'))
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-3 card px-4 py-2 text-xs">
      <Flag aria-hidden size={12} className="text-warn" />
      <span className="font-medium">{t('feedback.summary', { fp, missed })}</span>
      <span className="text-muted">{t('feedback.hint')}</span>
      <button
        type="button"
        onClick={() => void exportScenarios()}
        className="ml-auto rounded-md border border-border px-2 py-1 hover:bg-surface-2"
      >
        {t('feedback.export')}
      </button>
      {message && (
        <p role="status" className="w-full break-all text-muted">
          {message}
        </p>
      )}
    </div>
  )
}

function Body({ data }: { data: DashboardData }) {
  const { t, i18n } = useTranslation()
  const lng = i18n.language
  const num = (v: number, d = 1) => v.toLocaleString(lng, { maximumFractionDigits: d })
  const stoppedCalls =
    (data.tool_calls.blocked ?? 0) + (data.tool_calls.rejected ?? 0) + (data.tool_calls.expired ?? 0)
  const totalCalls = Object.values(data.tool_calls).reduce((a, b) => a + b, 0)
  const empty = data.requests === 0
  const before = empty ? null : data.previous
  const topRule = data.top_rules[0]
  const roundSign = (v: number) => Math.sign(Math.round(v * 10))
  const signed = (v: number) => v.toLocaleString(lng, { maximumFractionDigits: 1, signDisplay: 'exceptZero' })
  const change = (now: number, then: number) => {
    const percent = then ? (100 * (now - then)) / then : 0
    return { text: `${signed(percent)} %`, sign: roundSign(percent) }
  }
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile
          label={t('dashboard.requests')}
          value={empty ? null : <AnimatedNumber n={data.requests} fmt={(v) => num(Math.round(v), 0)} />}
          delta={before && <Delta {...change(data.requests, before.requests)} />}
        />
        <Tile
          label={t('dashboard.blockRate')}
          value={
            data.block_rate === null ? null : (
              <AnimatedNumber n={data.block_rate * 100} fmt={(v) => `${num(v)} %`} />
            )
          }
          sub={t('dashboard.blockRateSub')}
          delta={
            before &&
            data.block_rate !== null && (
              <Delta
                // two percentages are compared in points, not as a percentage of a percentage
                text={t('dashboard.points', { value: signed(100 * (data.block_rate - before.block_rate)) })}
                sign={roundSign(100 * (data.block_rate - before.block_rate))}
              />
            )
          }
        />
        <Tile
          label={t('dashboard.latencyMean')}
          value={
            data.latency_mean_ms === null ? null : (
              <AnimatedNumber n={data.latency_mean_ms} fmt={(v) => `${num(v)} ms`} />
            )
          }
          sub={data.latency_p95_ms === null ? undefined : `p95: ${num(data.latency_p95_ms)} ms`}
          delta={
            before &&
            data.latency_mean_ms !== null && (
              <Delta {...change(data.latency_mean_ms, before.latency_mean_ms)} lowerIsBetter />
            )
          }
        />
        <Tile
          label={t('dashboard.topRule')}
          value={
            topRule ? (
              <span className="block truncate font-mono text-base leading-8" title={topRule[0]}>
                {topRule[0]}
              </span>
            ) : null
          }
          sub={topRule && t('dashboard.topRuleSub', { count: topRule[1] })}
        />
      </div>
      {totalCalls > 0 && (
        <p className="text-xs text-muted">
          {t('dashboard.toolCalls')}: <strong className="text-text">{`${stoppedCalls} / ${totalCalls}`}</strong> (
          {t('dashboard.toolCallsSub')})
        </p>
      )}
      {(data.overrides > 0 || data.shadow_passes > 0) && (
        <p className="text-xs text-warn">
          {t('dashboard.bypassed', { overrides: data.overrides, shadow: data.shadow_passes })}
        </p>
      )}
      <FeedbackRow fp={data.feedback.false_positive ?? 0} missed={data.feedback.missed_attack ?? 0} />
      {empty ? (
        <div className="card">
          <EmptyState
            icon={ChartColumn}
            title={t('dashboard.insufficientLong')}
            message={t('dashboard.emptyHint')}
            action={
              <a href="#/chat" className="btn-shine rounded-md px-3.5 py-2 text-sm font-medium text-accent-text">
                {t('status.openChat')}
              </a>
            }
          />
        </div>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="card min-w-0 p-5 lg:col-span-2">
              <h2 className="text-base font-semibold">{t('dashboard.stageTimeline')}</h2>
              <p className="mb-3 text-xs text-muted">{t('dashboard.logScale')}</p>
              <Suspense fallback={<div className="skeleton h-56" />}>
                <LatencyChart data={data} />
              </Suspense>
              <LatencyTable data={data} />
            </div>
            <div className="card min-w-0 p-5">
              <h2 className="mb-3 text-base font-semibold">{t('dashboard.distribution')}</h2>
              <Suspense fallback={<div className="skeleton h-40" />}>
                <VerdictDonut data={data} />
              </Suspense>
            </div>
          </div>
          <Timeline data={data} />
          <div className="grid gap-4 lg:grid-cols-3">
            <Bars
              title={t('dashboard.stageLatency')}
              rows={Object.entries(data.stage_latency_ms).sort(
                ([a], [b]) => STAGE_ORDER.indexOf(a) - STAGE_ORDER.indexOf(b),
              )}
              format={(v) => `${num(v, 2)} ms`}
              label={(k) => t(`dashboard.stage_${k}`, { defaultValue: k })}
            />
            <Bars
              title={t('dashboard.categories')}
              rows={Object.entries(data.categories)}
              format={(v) => num(v, 0)}
              label={(k) => t(`category.${k}`, { defaultValue: k })}
            />
            <Bars
              title={t('dashboard.topRules')}
              rows={data.top_rules}
              format={(v) => num(v, 0)}
              label={(k) => k}
              mono
            />
          </div>
        </>
      )}
    </>
  )
}

/** The values of the latency chart, for reading without the drawing. */
function LatencyTable({ data }: { data: DashboardData }) {
  const { t, i18n } = useTranslation()
  const stages = LINE_STAGES.filter((s) => data.stage_timeline.some((b) => b.ms[s.id] !== undefined))
  return (
    <details className="mt-3 text-xs">
      <summary className="cursor-pointer text-muted">{t('dashboard.table')} (ms)</summary>
      <table className="mt-2 w-full tabular-nums">
        <thead>
          <tr className="text-muted">
            <th className="text-left font-medium">{t('dashboard.when')}</th>
            {stages.map((s) => (
              <th key={s.id} className="text-right font-medium">
                {s.id}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.stage_timeline.map((b) => (
            <tr key={b.start} className="border-t border-border">
              <td>{bucketLabel(bucketTime(b.start, data.bucket), data.bucket, i18n.language)}</td>
              {stages.map((s) => (
                <td key={s.id} className="text-right">
                  {b.ms[s.id]?.toLocaleString(i18n.language, { maximumFractionDigits: 3 }) ?? '—'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  )
}

const STAGE_ORDER = ['V', 'S0', 'S1', 'S2', 'S3', 'S4', 'S5', 'TG']

function Timeline({ data }: { data: DashboardData }) {
  const { t, i18n } = useTranslation()
  const [hover, setHover] = useState<number | null>(null)
  const buckets = data.timeline.map((b) => {
    const parts = GROUPS.map((g) => g.verdicts.reduce((n, v) => n + (b.counts[v] ?? 0), 0))
    return { ...b, parts, total: parts.reduce((a, c) => a + c, 0) }
  })
  const max = Math.max(1, ...buckets.map((b) => b.total))
  const fmt = (start: string) => bucketLabel(bucketTime(start, data.bucket), data.bucket, i18n.language)
  const tick = (i: number) => buckets.length <= 8 || i % Math.ceil(buckets.length / 8) === 0

  return (
    <div className="card p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{t('dashboard.timeline')}</h2>
        <ul className="flex flex-wrap gap-3 text-xs" aria-label={t('dashboard.legend')}>
          {GROUPS.map((g) => (
            <li key={g.key} className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: g.color }} aria-hidden />
              {t(`dashboard.group_${g.key}`)}
            </li>
          ))}
        </ul>
      </div>
      <div className="relative">
        {/* Recessive grid: one baseline and a max line. */}
        <div className="absolute inset-x-0 top-0 border-t border-dashed border-border" aria-hidden />
        <span className="absolute -top-2 right-0 bg-surface pl-1 text-[10px] text-muted">{max}</span>
        <div className="flex items-end gap-1 border-b border-border" style={{ height: PLOT_H }}>
          {buckets.map((b, i) => (
            <div
              key={b.start}
              className="relative flex h-full flex-1 cursor-default items-end justify-center"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
            >
              <div className="flex w-full max-w-6 flex-col-reverse" style={{ height: (b.total / max) * PLOT_H }}>
                {GROUPS.map((g, j) => {
                  const n = b.parts[j] ?? 0
                  if (!n) return null
                  return (
                    <div
                      key={g.key}
                      style={{
                        height: `${(100 * n) / b.total}%`,
                        background: g.color,
                        // 2px surface gap between stacked segments; rounded data end only on top.
                        borderTop: '2px solid var(--surface)',
                        borderRadius: j === b.parts.findLastIndex((x) => x > 0) ? '4px 4px 0 0' : 0,
                      }}
                    />
                  )
                })}
              </div>
              {hover === i && (
                <div
                  role="tooltip"
                  className="pointer-events-none absolute bottom-full z-10 mb-2 w-max rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs shadow-lg"
                >
                  <div className="font-semibold">{fmt(b.start)}</div>
                  {Object.entries(b.counts).map(([v, n]) => (
                    <div key={v} className="tabular-nums">
                      {v}: {n}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="mt-1 flex gap-1 text-[10px] text-muted">
          {buckets.map((b, i) => (
            <span key={b.start} className="flex-1 truncate text-center">
              {tick(i) ? fmt(b.start) : ''}
            </span>
          ))}
        </div>
      </div>
      <details className="mt-3 text-xs">
        <summary className="cursor-pointer text-muted">{t('dashboard.table')}</summary>
        <table className="mt-2 w-full tabular-nums">
          <thead>
            <tr className="text-muted">
              <th className="text-left font-medium">{t('dashboard.when')}</th>
              {VERDICTS.map((v) => (
                <th key={v} className="text-right font-medium">
                  {v}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {buckets.map((b) => (
              <tr key={b.start} className="border-t border-border">
                <td>{fmt(b.start)}</td>
                {VERDICTS.map((v) => (
                  <td key={v} className="text-right">
                    {b.counts[v] ?? 0}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  )
}

function Bars({
  title,
  rows,
  format,
  label,
  mono = false,
}: {
  title: string
  rows: [string, number][]
  format: (v: number) => string
  label: (k: string) => string
  mono?: boolean
}) {
  const { t } = useTranslation()
  const max = Math.max(0, ...rows.map(([, v]) => v))
  return (
    <div className="card p-5">
      <h2 className="mb-3 text-base font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">{t('dashboard.insufficient')}</p>
      ) : (
        <ul className="space-y-2">
          {rows.map(([k, v]) => (
            <li key={k} title={`${label(k)}: ${format(v)}`}>
              <div className="flex justify-between gap-2 text-xs">
                <span className={`truncate ${mono ? 'font-mono' : ''}`}>{label(k)}</span>
                <span className="tabular-nums text-muted">{format(v)}</span>
              </div>
              <div className="mt-1 h-3">
                <div
                  className="h-full"
                  style={{
                    width: `${max ? Math.max(2, (100 * v) / max) : 0}%`,
                    background: 'var(--viz-series)',
                    borderRadius: '0 4px 4px 0',
                  }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
