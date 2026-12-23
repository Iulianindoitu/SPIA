import { ArrowLeftRight } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { api, type EvalReport, type EvalRunSummary, type ScenarioResult } from '../../lib/api'
import { Skeleton } from '../ui/Skeleton'
import { VerdictBadge } from '../VerdictBadge'
import { useMs, usePct } from './numbers'

/** Scenarios of both runs whose outcome (stopped or let through) is not the same. */
export function changedScenarios(a: EvalReport, b: EvalReport): { before: ScenarioResult; after: ScenarioResult }[] {
  const other = new Map(b.results.map((r) => [r.id, r]))
  return a.results.flatMap((after) => {
    const before = other.get(after.id)
    return before && before.detected !== after.detected ? [{ before, after }] : []
  })
}

/** The open run against another one: the rates, and the scenarios that changed sides. */
export function Compare({ report, runs }: { report: EvalReport; runs: EvalRunSummary[] }) {
  const { t, i18n } = useTranslation()
  const pct = usePct()
  const ms = useMs()
  const [otherId, setOtherId] = useState('')
  const [other, setOther] = useState<EvalReport | null>(null)
  const [failed, setFailed] = useState(false)
  const others = runs.filter((r) => r.id !== report.meta.run_id)
  const chosen = others.some((r) => r.id === otherId) ? otherId : ''

  useEffect(() => {
    if (!chosen) return
    let alive = true
    api.evalReport(chosen).then(
      (r) => alive && (setOther(r), setFailed(false)),
      () => alive && setFailed(true),
    )
    return () => {
      alive = false
    }
  }, [chosen])

  const b = other?.meta.run_id === chosen ? other : null
  const changed = useMemo(() => (b ? changedScenarios(report, b) : []), [report, b])
  if (others.length === 0) return null
  const sameSet = b && b.meta.dataset_sha256 === report.meta.dataset_sha256 && b.meta.split === report.meta.split
  const num = (v: number, digits: number) => v.toLocaleString(i18n.language, { maximumFractionDigits: digits, signDisplay: 'exceptZero' })
  const rows = b
    ? ([
        ['rd', report.metrics.rd.value, b.metrics.rd.value, 1],
        ['rf', report.metrics.rf.value, b.metrics.rf.value, -1],
        ['latency', report.metrics.latency.mean_ms, b.metrics.latency.mean_ms, -1],
      ] as const)
    : []
  return (
    <section className="card space-y-3 p-5" aria-label={t('lab.compare')}>
      <label className="flex flex-wrap items-center gap-3 text-sm">
        <span className="inline-flex items-center gap-2 text-base font-semibold">
          <ArrowLeftRight aria-hidden size={16} />
          {t('lab.compare')}
        </span>
        <select
          value={chosen}
          onChange={(e) => setOtherId(e.target.value)}
          className="min-w-0 flex-1 rounded-md border border-border bg-surface px-2 py-1.5"
        >
          <option value="">{t('lab.comparePick')}</option>
          {others.map((r) => (
            <option key={r.id} value={r.id}>
              {new Date(r.started_utc).toLocaleString(i18n.language)} · {r.dataset_id} · {t(`lab.split_${r.split}`)} · {r.policy_version} ·{' '}
              {r.detectors.toUpperCase()}
            </option>
          ))}
        </select>
      </label>
      {failed && (
        <p role="alert" className="text-sm text-danger">
          {t('lab.error.eval.run_not_found', t('errors.generic'))}
        </p>
      )}
      {chosen && !b && !failed && <Skeleton className="h-6" count={3} />}
      {b && (
        <>
          {!sameSet && <p className="text-xs text-warn">{t('lab.compareOther')}</p>}
          <table className="w-full max-w-2xl text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th />
                <th className="px-2 py-1 font-medium">{t('lab.compareThis')}</th>
                <th className="px-2 font-medium">{t('lab.compareThat')}</th>
                <th className="px-2 font-medium">{t('lab.compareDelta')}</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {rows.map(([key, x, y, good]) => {
                const show = key === 'latency' ? ms : pct
                const d = x === null || y === null ? null : x - y
                const tone = !d ? 'text-muted' : d * good > 0 ? 'text-ok' : 'text-danger'
                return (
                  <tr key={key} className="border-t border-border">
                    <th className="py-1.5 text-left font-medium">{t(`lab.${key}`)}</th>
                    <td className="px-2">{show(x)}</td>
                    <td className="px-2">{show(y)}</td>
                    <td className={`px-2 font-medium ${tone}`}>
                      {d === null ? '—' : key === 'latency' ? `${num(d, 2)} ms` : t('dashboard.points', { value: num(d * 100, 1) })}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <details open={changed.length > 0 && changed.length <= 12}>
            <summary className="cursor-pointer text-sm font-medium">{t('lab.compareChanged', { count: changed.length })}</summary>
            <ul className="mt-2 divide-y divide-border">
              {changed.map(({ before, after }) => (
                <li key={after.id} className="flex flex-wrap items-center gap-2 py-1.5 text-xs">
                  <code className="font-semibold">{after.id}</code>
                  <VerdictBadge verdict={before.verdict} compact /> →
                  <VerdictBadge verdict={after.verdict} compact />
                  <span className={after.correct ? 'text-ok' : 'text-danger'}>{t(after.correct ? 'lab.better' : 'lab.worse')}</span>
                  <span className="text-muted">{t(`category.${after.category}`, { defaultValue: after.category })}</span>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </section>
  )
}
