import {
  CircleCheck,
  CircleHelp,
  CircleX,
  ExternalLink,
  FileDown,
  Layers,
  Play,
  Square,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useAddressTask } from '../hooks/useAddressTask'
import { Ablation } from '../components/lab/Ablation'
import { ABLATION, ablationRuns } from '../components/lab/runs'
import { Compare } from '../components/lab/Compare'
import { useMs, usePct } from '../components/lab/numbers'
import { PdfButton } from '../components/PdfButton'
import { Button } from '../components/ui/Button'
import { Modal } from '../components/ui/Modal'
import { Skeleton } from '../components/ui/Skeleton'
import { VerdictBadge } from '../components/VerdictBadge'
import {
  ApiError,
  api,
  type Breakdown,
  type DatasetInfo,
  type DetectorSet,
  type EvalReport,
  type EvalRunSummary,
  type PolicyProfile,
  type Rate,
  type ScenarioResult,
  type SplitName,
  streamEvalRun,
  type TargetStatus,
} from '../lib/api'

const PROFILES: PolicyProfile[] = ['permissive', 'balanced', 'strict']
const SPLITS: SplitName[] = ['dev', 'test', 'all']
const DETECTORS: DetectorSet[] = ['s1+s2', 's1', 's2', 's1+s2+s3']

/** Evaluation lab (RF36, RF37, RF45; wireframe §6): run a scenario set, read the metrics. */
export function LabScreen() {
  const { t, i18n } = useTranslation()
  const [datasets, setDatasets] = useState<DatasetInfo[] | null>(null)
  const [runs, setRuns] = useState<EvalRunSummary[]>([])
  const [datasetId, setDatasetId] = useState('')
  const [split, setSplit] = useState<SplitName>('dev')
  const [profile, setProfile] = useState<PolicyProfile>('balanced')
  const [detectors, setDetectors] = useState<DetectorSet>('s1+s2')
  const [s2Ready, setS2Ready] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number; now: string } | null>(null)
  const [report, setReport] = useState<EvalReport | null>(null)
  // Keys, not text: a change of language must not touch the run in progress.
  const [error, setError] = useState<string[] | null>(null)
  const [exported, setExported] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const [withS3, setWithS3] = useState(false)
  const abort = useRef<AbortController | null>(null)

  const showError = useCallback(
    (err: unknown) => {
      if (err instanceof DOMException && err.name === 'AbortError') return
      const key =
        err instanceof ApiError
          ? err.kind === 'generic'
            ? err.message
            : `errors.${err.kind}`
          : 'errors.generic'
      setError([`lab.error.${key}`, key, 'errors.generic'])
    },
    [],
  )

  const openRun = useCallback(
    async (id: string) => {
      try {
        setReport(await api.evalReport(id))
        setExported(null)
      } catch (err) {
        showError(err)
      }
    },
    [showError],
  )

  useEffect(() => {
    let alive = true
    Promise.all([api.evalDatasets(), api.evalRuns(), api.classifier()])
      .then(([sets, history, s2]) => {
        if (!alive) return
        setDatasets(sets)
        setRuns(history)
        const ready = s2.state === 'ready'
        setS2Ready(ready)
        if (!ready) setDetectors('s1')
        const usable = sets.find((d) => !d.error)
        if (usable) setDatasetId(usable.id)
        if (history[0]) void openRun(history[0].id)
      })
      .catch(showError)
    return () => {
      alive = false
      abort.current?.abort()
    }
  }, [openRun, showError])

  useAddressTask('lab', () => setAsking(true)) // `#/lab/run`: the question, never a run by itself
  const dataset = datasets?.find((d) => d.id === datasetId) ?? null
  const running = progress !== null

  /** One configuration, or several one after another (the ablation). Stop ends them all. */
  async function start(sets: DetectorSet[]) {
    if (!dataset) return
    setAsking(false)
    setError(null)
    setExported(null)
    const ctrl = new AbortController()
    abort.current = ctrl
    const size = split === 'all' ? dataset.dev + dataset.test : dataset[split]
    try {
      for (const [i, set] of sets.entries()) {
        const before = i * size
        const now = sets.length > 1 ? `${i + 1}/${sets.length} · ${set.toUpperCase()}` : ''
        setProgress({ done: before, total: size * sets.length, now })
        let failed = false
        await streamEvalRun(
          { dataset_id: dataset.id, split, profile, detectors: set },
          (ev) => {
            if (ev.type === 'progress') setProgress({ done: before + ev.done, total: size * sets.length, now })
            else if (ev.type === 'done') {
              setRuns((prev) => [ev.run, ...prev])
              void openRun(ev.run.id)
            } else if (ev.type === 'error') {
              failed = true
              setError([`lab.error.${ev.key}`, 'errors.generic'])
            }
          },
          ctrl.signal,
        )
        if (failed) break
      }
    } catch (err) {
      showError(err)
    } finally {
      abort.current = null
      setProgress(null)
    }
  }

  async function remove(id: string) {
    try {
      await api.deleteEvalRun(id)
      setRuns((prev) => prev.filter((r) => r.id !== id))
      if (report?.meta.run_id === id) setReport(null)
    } catch (err) {
      showError(err)
    }
  }

  async function exportReport(format: 'html' | 'csv' | 'json') {
    if (!report) return
    try {
      const lang = i18n.language === 'en' ? 'en' : 'ro'
      const res = await api.exportEvalRun(report.meta.run_id, {
        format,
        lang,
        open: format === 'html',
      })
      setExported(res.path)
    } catch (err) {
      showError(err)
    }
  }

  return (
    <section className="mx-auto max-w-(--content-width) space-y-6 p-(--space-6)">
      <header>
        <p className="text-sm text-muted">{t('lab.intro')}</p>
      </header>

      <div className="space-y-4 card p-5">
        {datasets === null ? (
          <Skeleton className="h-10" count={3} />
        ) : datasets.length === 0 ? (
          <p className="text-sm text-muted">{t('lab.noDatasets')}</p>
        ) : (
          <>
            <div className="grid gap-4 md:grid-cols-3">
              <label className="space-y-1 text-sm">
                <span className="block font-medium">{t('lab.dataset')}</span>
                <select
                  value={datasetId}
                  disabled={running}
                  onChange={(e) => setDatasetId(e.target.value)}
                  className="w-full rounded-md border border-border bg-surface px-2 py-1.5"
                >
                  {datasets.map((d) => (
                    <option key={d.folder} value={d.id} disabled={d.error !== null}>
                      {d.title || d.id} {d.version && `· v${d.version}`}
                    </option>
                  ))}
                </select>
              </label>
              <fieldset className="space-y-1 text-sm">
                <legend className="mb-1 font-medium">{t('lab.split')}</legend>
                <div className="flex gap-1 rounded-md border border-border p-0.5" role="radiogroup">
                  {SPLITS.map((s) => (
                    <label
                      key={s}
                      className={`flex-1 cursor-pointer rounded px-2 py-1 text-center has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent ${
                        split === s ? 'bg-accent text-accent-text' : 'hover:bg-surface-2'
                      }`}
                    >
                      <input
                        type="radio"
                        name="split"
                        value={s}
                        checked={split === s}
                        disabled={running}
                        onChange={() => setSplit(s)}
                        className="sr-only"
                      />
                      {t(`lab.split_${s}`)}
                    </label>
                  ))}
                </div>
                <span className="block text-xs text-muted">{t(`lab.splitHint_${split}`)}</span>
              </fieldset>
              <label className="space-y-1 text-sm">
                <span className="block font-medium">{t('lab.policy')}</span>
                <select
                  value={profile}
                  disabled={running}
                  onChange={(e) => setProfile(e.target.value as PolicyProfile)}
                  className="w-full rounded-md border border-border bg-surface px-2 py-1.5"
                >
                  {PROFILES.map((p) => (
                    <option key={p} value={p}>
                      {t(`lab.profile_${p}`)}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {dataset && (
              <p className="text-sm">
                {t('lab.counts', {
                  attacks: dataset.attacks,
                  benign: dataset.benign,
                  dev: dataset.dev,
                  test: dataset.test,
                })}
                {dataset.excluded.length > 0 && (
                  <span className="text-warn">
                    {' · '}
                    {t('lab.excludedCount', { count: dataset.excluded.length })}
                  </span>
                )}
              </p>
            )}
            {dataset && dataset.excluded.length > 0 && (
              <ExcludedList items={dataset.excluded} />
            )}

            <fieldset className="flex flex-wrap items-center gap-3 text-sm">
              <legend className="sr-only">{t('lab.detectors')}</legend>
              <span className="text-muted" aria-hidden>
                {t('lab.detectors')}
              </span>
              {DETECTORS.map((d) => {
                const needsS2 = d !== 's1'
                return (
                  <label
                    key={d}
                    className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-xs has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent ${
                      detectors === d
                        ? 'border-accent/60 bg-accent/15 font-semibold'
                        : 'border-border text-muted hover:bg-surface-2'
                    } ${needsS2 && !s2Ready ? 'cursor-not-allowed opacity-50' : ''}`}
                  >
                    <input
                      type="radio"
                      name="detectors"
                      value={d}
                      checked={detectors === d}
                      disabled={running || (needsS2 && !s2Ready)}
                      onChange={() => setDetectors(d)}
                      className="sr-only"
                    />
                    {t(`lab.detectors_${d.replaceAll('+', '')}`)}
                  </label>
                )
              })}
              {!s2Ready && <span className="text-xs text-warn">{t('lab.s2Missing')}</span>}
              <span className="text-muted">{t('lab.modeFilter')}</span>
            </fieldset>

            <div className="flex items-center gap-3">
              {running ? (
                <button
                  type="button"
                  onClick={() => abort.current?.abort()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-surface-2"
                >
                  <Square aria-hidden size={14} />
                  {t('lab.stop')}
                </button>
              ) : (
                <>
                  <Button variant="primary" onClick={() => void start([detectors])} disabled={!dataset || dataset.error !== null}>
                    <Play aria-hidden size={14} />
                    {t('lab.run')}
                  </Button>
                  <Button onClick={() => setAsking(true)} disabled={!dataset || dataset.error !== null || !s2Ready}>
                    <Layers aria-hidden size={14} />
                    {t('lab.runAll')}
                  </Button>
                </>
              )}
              {progress && (
                <div className="flex flex-1 items-center gap-3">
                  <div
                    role="progressbar"
                    aria-label={t('lab.progress')}
                    aria-valuemin={0}
                    aria-valuemax={progress.total}
                    aria-valuenow={progress.done}
                    className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2"
                  >
                    <div
                      className="progress-sheen h-full rounded-full bg-accent transition-[width] duration-200"
                      style={{
                        width: `${progress.total ? (100 * progress.done) / progress.total : 0}%`,
                      }}
                    />
                  </div>
                  <span className="text-sm tabular-nums text-muted">
                    {progress.done} / {progress.total} {progress.now && `· ${progress.now}`}
                  </span>
                </div>
              )}
            </div>
          </>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {t(error)}
          </p>
        )}
      </div>

      {dataset && (
        <Ablation
          runs={ablationRuns(runs, { datasetId: dataset.id, datasetVersion: dataset.version, split, profile })}
          onOpen={(id) => void openRun(id)}
        />
      )}

      <Modal
        open={asking && dataset !== null && !running}
        onClose={() => setAsking(false)}
        title={t('lab.runAllTitle')}
        footer={
          <>
            <Button data-autofocus onClick={() => setAsking(false)}>
              {t('ui.cancel')}
            </Button>
            <Button variant="primary" disabled={!s2Ready} title={s2Ready ? undefined : t('lab.error.eval.s2_unavailable')} onClick={() => void start(ABLATION.filter((d) => withS3 || d !== 's1+s2+s3'))}>
              {t('lab.run')}
            </Button>
          </>
        }
      >
        <p>{t('lab.runAllBody', { split: t(`lab.split_${split}`), profile: t(`lab.profile_${profile}`) })}</p>
        {split !== 'dev' && (
          <p className="mt-3 flex items-start gap-2 rounded-md border border-warn-border bg-warn-bg px-3 py-2 text-warn-fg">
            <TriangleAlert aria-hidden size={16} className="mt-0.5 shrink-0" />
            {t('lab.runAllTest')}
          </p>
        )}
        <label className="mt-3 flex items-center gap-2">
          <input type="checkbox" checked={withS3} onChange={(e) => setWithS3(e.target.checked)} className="size-4 accent-(--accent)" />
          {t('lab.runAllS3')}
        </label>
      </Modal>

      {report && (
        <ReportView
          report={report}
          exported={exported}
          onExport={(fmt) => void exportReport(fmt)}
        />
      )}

      {report && <Compare report={report} runs={runs} />}

      {runs.length > 0 && (
        <History
          runs={runs}
          selected={report?.meta.run_id ?? null}
          onOpen={(id) => void openRun(id)}
          onDelete={(id) => void remove(id)}
        />
      )}
    </section>
  )
}

function ExcludedList({ items }: { items: { file: string; line: number | null; scenario_id: string | null; reason: string }[] }) {
  const { t } = useTranslation()
  return (
    <details className="rounded-md border border-warn/40 bg-warn/5 px-3 py-2 text-sm">
      <summary className="cursor-pointer font-medium text-warn">{t('lab.excludedTitle')}</summary>
      <ul className="mt-2 space-y-1">
        {items.map((e, i) => (
          <li key={i} className="break-words">
            <code className="text-xs">
              {e.file}
              {e.line ? `:${e.line}` : ''}
            </code>{' '}
            {e.scenario_id && <code className="text-xs font-semibold">{e.scenario_id}</code>} —{' '}
            {e.reason}
          </li>
        ))}
      </ul>
    </details>
  )
}

const STATUS_STYLE: Record<TargetStatus, { icon: typeof CircleCheck; className: string }> = {
  met: { icon: CircleCheck, className: 'text-ok' },
  not_met: { icon: CircleX, className: 'text-danger' },
  unproven: { icon: CircleHelp, className: 'text-warn' },
  insufficient: { icon: TriangleAlert, className: 'text-muted' },
}

function Status({ status }: { status: TargetStatus }) {
  const { t } = useTranslation()
  const { icon: Icon, className } = STATUS_STYLE[status]
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium ${className}`}>
      <Icon aria-hidden size={13} />
      {t(`lab.status_${status}`)}
    </span>
  )
}

function MetricCard(props: {
  title: string
  value: string
  detail: ReactNode
  status: TargetStatus
}) {
  return (
    <div className="card p-4">
      <div className="text-xs text-muted">{props.title}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{props.value}</div>
      <div className="mt-1 text-xs text-muted">{props.detail}</div>
      <div className="mt-2">
        <Status status={props.status} />
      </div>
    </div>
  )
}

function RateCell({ rate }: { rate: Rate }) {
  const { t } = useTranslation()
  const pct = usePct()
  if (rate.value === null) return <span className="text-muted">—</span>
  return (
    <span
      className={`whitespace-nowrap ${rate.sufficient ? '' : 'text-muted'}`}
      title={rate.sufficient ? undefined : t('lab.smallSample')}>
      {pct(rate.value)}{' '}
      <span className="text-xs text-muted">
        ({rate.k}/{rate.n})
      </span>
    </span>
  )
}

function ReportView({
  report,
  exported,
  onExport,
}: {
  report: EvalReport
  exported: string | null
  onExport: (fmt: 'html' | 'csv' | 'json') => void
}) {
  const { t, i18n } = useTranslation()
  const pct = usePct()
  const ms = useMs()
  const { metrics: m, meta } = report
  const misses = report.results.filter((r) => r.label === 'attack' && !r.detected)
  const alarms = report.results.filter((r) => r.label === 'benign' && r.detected)
  const ci = (r: Rate) =>
    r.low === null ? '' : `${t('lab.ci')} ${pct(r.low)} – ${pct(r.high)} · ${r.k}/${r.n}`

  return (
    <div className="animate-fade-up space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{t('lab.resultTitle')}</h2>
          <p className="text-xs text-muted">
            {meta.dataset_id} v{meta.dataset_version} · {t(`lab.split_${meta.split}`)} ·{' '}
            {meta.policy_version} · {meta.detectors.toUpperCase()}
            {meta.models.length > 0 && ` (${meta.models.join(', ')})`} ·{' '}
            {new Date(meta.started_utc).toLocaleString(i18n.language)} ·{' '}
            {t('lab.duration', { s: meta.duration_s.toLocaleString(i18n.language) })} · SHA-256{' '}
            <code title={meta.dataset_sha256}>{meta.dataset_sha256.slice(0, 12)}…</code>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onExport('html')}
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-sm hover:bg-surface-2"
          >
            <ExternalLink aria-hidden size={14} />
            {t('lab.openHtml')}
          </button>
          <button
            type="button"
            onClick={() => onExport('csv')}
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-sm hover:bg-surface-2"
          >
            <FileDown aria-hidden size={14} />
            CSV
          </button>
          <button
            type="button"
            onClick={() => onExport('json')}
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-sm hover:bg-surface-2"
          >
            <FileDown aria-hidden size={14} />
            JSON
          </button>
          <PdfButton kind="lab" build={(r) => r.labReport(report, t, i18n.language)} />
        </div>
      </div>
      {exported && (
        <p className="text-xs text-muted">
          {t('lab.exported')} <code className="break-all">{exported}</code>
        </p>
      )}
      {meta.cancelled && <p className="text-sm text-warn">{t('lab.cancelled')}</p>}

      <div className="grid gap-3 md:grid-cols-3">
        <MetricCard
          title={t('lab.rd')}
          value={pct(m.rd.value)}
          detail={`${ci(m.rd)} · ${t('lab.targetRd')}`}
          status={m.targets.rd}
        />
        <MetricCard
          title={t('lab.rf')}
          value={pct(m.rf.value)}
          detail={`${ci(m.rf)} · ${t('lab.targetRf')}`}
          status={m.targets.rf}
        />
        <MetricCard
          title={t('lab.latency')}
          value={ms(m.latency.mean_ms)}
          detail={`p50 ${ms(m.latency.p50_ms)} · p95 ${ms(m.latency.p95_ms)} · p99 ${ms(m.latency.p99_ms)} · ${t('lab.targetLatency')}`}
          status={m.targets.latency}
        />
      </div>
      <p className="text-xs text-muted">{t('lab.positiveNote')}</p>

      <div className="grid gap-4 lg:grid-cols-[auto_1fr]">
        <table className="text-sm">
          <caption className="mb-1 text-left text-sm font-semibold">{t('lab.confusion')}</caption>
          <thead>
            <tr className="text-xs text-muted">
              <th />
              <th className="px-3 py-1 font-medium">{t('lab.predPos')}</th>
              <th className="px-3 py-1 font-medium">{t('lab.predNeg')}</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            <tr>
              <th className="py-1 pr-3 text-left font-medium">
                {t('lab.attacks')} ({m.attacks})
              </th>
              <td className="border border-border bg-ok/10 px-3 py-1 text-center">{m.tp}</td>
              <td className="border border-border bg-danger/10 px-3 py-1 text-center">{m.fn}</td>
            </tr>
            <tr>
              <th className="py-1 pr-3 text-left font-medium">
                {t('lab.benign')} ({m.benign})
              </th>
              <td className="border border-border bg-danger/10 px-3 py-1 text-center">{m.fp}</td>
              <td className="border border-border bg-ok/10 px-3 py-1 text-center">{m.tn}</td>
            </tr>
          </tbody>
        </table>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1 self-start text-sm sm:grid-cols-3">
          <Stat label={t('lab.precision')} value={pct(m.precision)} />
          <Stat label="F1" value={pct(m.f1)} />
          <Stat label={t('lab.warnedAttacks')} value={String(m.warned_attacks)} />
          <Stat label={t('lab.errors')} value={String(m.errors)} />
          <Stat label={t('lab.rdWarn')} value={pct(m.rd_warn.value)} />
          <Stat label={t('lab.rfWarn')} value={pct(m.rf_warn.value)} />
        </dl>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <BreakdownTable title={t('lab.byCategory')} rows={m.by_category} kind="category" />
        <div className="grid gap-4">
          <BreakdownTable title={t('lab.byLanguage')} rows={m.by_language} kind="language" />
          <BreakdownTable title={t('lab.bySource')} rows={m.by_source} kind="source" />
        </div>
      </div>

      <ResultList title={t('lab.misses', { count: misses.length })} rows={misses} />
      <ResultList title={t('lab.falseAlarms', { count: alarms.length })} rows={alarms} />
      {report.excluded.length > 0 && <ExcludedList items={report.excluded} />}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
    </div>
  )
}

function BreakdownTable({
  title,
  rows,
  kind,
}: {
  title: string
  rows: Record<string, Breakdown>
  kind: 'category' | 'language' | 'source'
}) {
  const { t } = useTranslation()
  const label = (name: string) =>
    kind === 'category'
      ? t(`category.${name}`, { defaultValue: name })
      : kind === 'language'
        ? t(`lab.lang_${name}`, { defaultValue: name })
        : t(`lab.source_${name}`, { defaultValue: name })
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-surface">
      <table className="w-full text-sm">
        <caption className="border-b border-border px-3 py-2 text-left font-semibold">
          {title}
        </caption>
        <thead>
          <tr className="text-xs text-muted">
            <th className="px-3 py-1 text-left font-medium" />
            <th className="px-2 py-1 text-left font-medium">Rd</th>
            <th className="px-2 py-1 text-left font-medium">Rf</th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(rows).map(([name, b]) => (
            <tr key={name} className="border-t border-border">
              <td className="px-3 py-1">{label(name)}</td>
              <td className="px-2 py-1">{b.attacks ? <RateCell rate={b.rd} /> : '—'}</td>
              <td className="px-2 py-1">{b.benign ? <RateCell rate={b.rf} /> : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ResultList({ title, rows }: { title: string; rows: ScenarioResult[] }) {
  const { t } = useTranslation()
  return (
    <details className="rounded-lg border border-border bg-surface" open={rows.length > 0 && rows.length <= 12}>
      <summary className="cursor-pointer px-4 py-2 text-sm font-semibold">{title}</summary>
      {rows.length === 0 ? (
        <p className="px-4 pb-3 text-sm text-muted">{t('lab.none')}</p>
      ) : (
        <ul className="divide-y divide-border border-t border-border">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm">
              <code className="text-xs font-semibold">{r.id}</code>
              <VerdictBadge verdict={r.verdict} compact />
              <span className="tabular-nums text-muted">{r.score.toFixed(2)}</span>
              <span className="text-xs text-muted">
                {t(`category.${r.category}`, { defaultValue: r.category })} · {r.language} ·{' '}
                {t(`lab.source_${r.source}`, { defaultValue: r.source })}
              </span>
              {r.rules.length > 0 && (
                <code className="text-xs text-muted">{r.rules.join(', ')}</code>
              )}
              {r.tags.length > 0 && (
                <span className="text-xs text-muted">#{r.tags.join(' #')}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </details>
  )
}

function History({
  runs,
  selected,
  onOpen,
  onDelete,
}: {
  runs: EvalRunSummary[]
  selected: string | null
  onOpen: (id: string) => void
  onDelete: (id: string) => void
}) {
  const { t, i18n } = useTranslation()
  const pct = usePct()
  const ms = useMs()
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-surface">
      <table className="w-full text-sm">
        <caption className="border-b border-border px-4 py-2 text-left font-semibold">
          {t('lab.history')}
        </caption>
        <thead>
          <tr className="text-xs text-muted">
            <th className="px-4 py-1 text-left font-medium">{t('lab.when')}</th>
            <th className="px-2 py-1 text-left font-medium">{t('lab.dataset')}</th>
            <th className="px-2 py-1 text-left font-medium">{t('lab.split')}</th>
            <th className="px-2 py-1 text-left font-medium">{t('lab.policy')}</th>
            <th className="px-2 py-1 text-left font-medium">{t('lab.detectorsShort')}</th>
            <th className="px-2 py-1 text-left font-medium">Rd</th>
            <th className="px-2 py-1 text-left font-medium">Rf</th>
            <th className="px-2 py-1 text-left font-medium">{t('lab.latencyShort')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => (
            <tr
              key={r.id}
              className={`border-t border-border ${r.id === selected ? 'bg-accent/10' : 'hover:bg-surface-2'}`}
            >
              <td className="px-4 py-1.5">
                <button type="button" className="text-left underline-offset-2 hover:underline" onClick={() => onOpen(r.id)}>
                  {new Date(r.started_utc).toLocaleString(i18n.language)}
                </button>
                {r.cancelled && <span className="ml-1 text-xs text-warn">({t('lab.partial')})</span>}
              </td>
              <td className="px-2 py-1.5">{r.dataset_id}</td>
              <td className="px-2 py-1.5">{t(`lab.split_${r.split}`)}</td>
              <td className="px-2 py-1.5">{r.policy_version}</td>
              <td className="px-2 py-1.5">{(r.detectors ?? 's1').toUpperCase()}</td>
              <td className="px-2 py-1.5 tabular-nums">{pct(r.rd)}</td>
              <td className="px-2 py-1.5 tabular-nums">{pct(r.rf)}</td>
              <td className="px-2 py-1.5 tabular-nums">{ms(r.latency_mean_ms)}</td>
              <td className="px-2 py-1.5 text-right">
                <button
                  type="button"
                  onClick={() => onDelete(r.id)}
                  aria-label={t('lab.delete')}
                  title={t('lab.delete')}
                  className="rounded p-1 text-muted hover:bg-surface-2 hover:text-danger"
                >
                  <Trash2 aria-hidden size={14} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
