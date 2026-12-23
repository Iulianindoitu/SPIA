import { useTranslation } from 'react-i18next'

import type { EvalRunSummary } from '../../lib/api'
import { Tooltip } from '../ui/Tooltip'
import { useMs, usePct } from './numbers'

const TARGET = { rd: 0.9, rf: 0.05 }

/** Ablation: the same scenarios with fewer or more layers, with Wilson 95% intervals. */
export function Ablation({ runs, onOpen }: { runs: EvalRunSummary[]; onOpen: (id: string) => void }) {
  const { t } = useTranslation()
  const pct = usePct()
  const ms = useMs()
  const name = (r: EvalRunSummary) => t(`lab.detectors_${r.detectors.replaceAll('+', '')}`)
  const ci = (low?: number | null, high?: number | null) => (low == null ? '' : `${pct(low)} – ${pct(high)}`)
  return (
    <section className="card space-y-4 p-5" aria-label={t('lab.ablation')}>
      <div>
        <h2 className="text-base font-semibold">{t('lab.ablation')}</h2>
        <p className="mt-1 text-xs text-muted">{t('lab.ablationHint')}</p>
      </div>
      {runs.length === 0 ? (
        <p className="text-sm text-muted">{t('lab.ablationEmpty')}</p>
      ) : (
        <>
          <div className="grid gap-6 lg:grid-cols-2">
            <Bars metric="rd" runs={runs} name={name} />
            <Bars metric="rf" runs={runs} name={name} />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted">
                <tr>
                  <th className="py-1 font-medium">{t('lab.detectorsShort')}</th>
                  <th className="px-2 font-medium">Rd</th>
                  <th className="px-2 font-medium">{t('lab.ci')}</th>
                  <th className="px-2 font-medium">Rf</th>
                  <th className="px-2 font-medium">{t('lab.ci')}</th>
                  <th className="px-2 font-medium">{t('lab.latencyShort')}</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {runs.map((r) => (
                  <tr key={r.id} className="border-t border-border">
                    <td className="py-1.5">
                      <button type="button" onClick={() => onOpen(r.id)} className="text-left font-medium underline-offset-2 hover:underline">
                        {name(r)}
                      </button>
                    </td>
                    <td className="px-2">{pct(r.rd)}</td>
                    <td className="px-2 text-xs text-muted">{ci(r.rd_low, r.rd_high)}</td>
                    <td className="px-2">{pct(r.rf)}</td>
                    <td className="px-2 text-xs text-muted">{ci(r.rf_low, r.rf_high)}</td>
                    <td className="px-2">{ms(r.latency_mean_ms)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}

/** One panel per rate: detection sits near 100% and false alarms near 0%, so each has its own
 *  scale. One hue, because the rows are named; the whisker is the interval. */
function Bars({ metric, runs, name }: { metric: 'rd' | 'rf'; runs: EvalRunSummary[]; name: (r: EvalRunSummary) => string }) {
  const { t } = useTranslation()
  const pct = usePct()
  const top = Math.max(TARGET[metric], ...runs.map((r) => r[`${metric}_high`] ?? r[metric] ?? 0))
  const max = metric === 'rd' ? 1 : Math.min(1, Math.ceil(top * 1.1 * 20) / 20)
  const at = (v: number) => `${(100 * Math.min(v, max)) / max}%`
  return (
    <figure>
      <figcaption className="mb-2 text-sm font-semibold">
        {t(`lab.${metric}`)} <span className="text-xs font-normal text-muted">{t(metric === 'rd' ? 'lab.targetRd' : 'lab.targetRf')}</span>
      </figcaption>
      <ul className="space-y-3">
        {runs.map((r) => {
          const value = r[metric]
          const low = r[`${metric}_low`]
          const high = r[`${metric}_high`]
          const text = `${name(r)}: ${pct(value)}${low == null ? '' : ` (${t('lab.ci')} ${pct(low)} – ${pct(high)})`}`
          return (
            <li key={r.id}>
              <div className="mb-1 flex justify-between gap-2 text-xs">
                <span>{name(r)}</span>
                <span className="font-semibold tabular-nums">{pct(value)}</span>
              </div>
              <Tooltip text={text} block>
                <div role="img" aria-label={text} tabIndex={0} className="relative h-6 w-full rounded-sm">
                  <span className="absolute inset-y-1 left-0 w-full rounded-sm bg-surface-2" />
                  {value !== null && (
                    <span className="absolute inset-y-1 left-0 rounded-r-sm bg-(--viz-series)" style={{ width: at(value) }} />
                  )}
                  {low != null && high != null && (
                    <span
                      data-whisker
                      className="absolute inset-y-1.5 border-x-2 border-text"
                      style={{ left: at(low), width: `${(100 * (Math.min(high, max) - Math.min(low, max))) / max}%` }}
                    >
                      <span className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 bg-text" />
                    </span>
                  )}
                  <span className="absolute inset-y-0 border-l-2 border-dashed border-muted" style={{ left: at(TARGET[metric]) }} />
                </div>
              </Tooltip>
            </li>
          )
        })}
      </ul>
      <div aria-hidden className="mt-1 flex justify-between text-[11px] text-muted tabular-nums">
        <span>0 %</span>
        <span>{pct(max)}</span>
      </div>
      <p className="text-[11px] text-muted">{t('lab.chartLegend')}</p>
    </figure>
  )
}
