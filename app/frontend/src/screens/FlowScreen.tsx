import { ChevronLeft, ChevronRight, Pause, Play, Radio, SkipBack, SkipForward, Workflow } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { VerdictBadge } from '../components/VerdictBadge'
import { usePolling } from '../hooks/usePolling'
import { api, type AuditEvent, type RunSummary, type Verdict } from '../lib/api'

// The pipeline as drawn in wireframe §2. S3 (judge) and S5 (output filter) are drawn only when
// the run used them; S3 comes after S4 because it only sees decisions S4 left in the grey zone.
const NODES = ['input', 'V', 'S0', 'S1', 'S2', 'S4', 'S3', 'action', 'S5'] as const
type NodeId = (typeof NODES)[number]
const OPTIONAL: readonly NodeId[] = ['S3', 'S5']
const SPEEDS = [0.5, 1, 2, 4]
const STEP_MS = 900
// One row when the nodes fit, otherwise a vertical list: from 700 px for the usual seven
// nodes, from 900 px when S3 or S5 are drawn too.
const ROW = {
  list: '@[43.75rem]:flex-row @[43.75rem]:items-stretch @[43.75rem]:gap-0',
  node: '@[43.75rem]:block',
  link: '@[43.75rem]:block',
}
const WIDE_ROW = {
  list: '@[56rem]:flex-row @[56rem]:items-stretch @[56rem]:gap-0',
  node: '@[56rem]:block',
  link: '@[56rem]:block',
}

function nodeOf(e: AuditEvent): NodeId {
  if (e.stage === 'input') return 'input'
  if ((NODES as readonly string[]).includes(e.stage)) return e.stage as NodeId
  return 'action' // model call, blocked, shadow pass, withheld document...
}

/** Flow view (RF26, RNF26): the real stages of a run, replayed step by step from the log. */
export function FlowScreen() {
  const { t, i18n } = useTranslation()
  const [selected, setSelected] = useState<string | null>(null)
  const [live, setLive] = useState(true)
  const [detail, setDetail] = useState<{ run: RunSummary; events: AuditEvent[] } | null>(null)
  const [step, setStep] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const follow = useRef({ live: true, selected: null as string | null })
  useEffect(() => {
    follow.current.live = live
  }, [live])

  const open = useCallback(async (id: string, autoplay: boolean) => {
    const d = await api.run(id)
    follow.current.selected = id
    setSelected(id)
    setDetail(d)
    setStep(autoplay ? 0 : d.events.length - 1)
    setPlaying(autoplay)
  }, [])

  // Live: every poll checks for a newer run and plays it as soon as it appears.
  const fetchRuns = useCallback(async () => {
    const list = await api.runs(40)
    const newest = list[0]?.id
    const { live: following, selected: current } = follow.current
    if (newest && newest !== current && (following || current === null)) void open(newest, following)
    return list
  }, [open])
  const runs = usePolling(fetchRuns, 2000)

  const events = useMemo(() => detail?.events ?? [], [detail])
  const last = events.length - 1
  useEffect(() => {
    if (!playing || step >= last) return
    const timer = window.setTimeout(() => {
      setStep(step + 1)
      if (step + 1 >= last) setPlaying(false)
    }, STEP_MS / speed)
    return () => window.clearTimeout(timer)
  }, [playing, step, last, speed])

  const reached = useMemo(() => {
    const map = new Map<NodeId, AuditEvent[]>()
    events.slice(0, step + 1).forEach((e) => map.set(nodeOf(e), [...(map.get(nodeOf(e)) ?? []), e]))
    return map
  }, [events, step])
  const current = events[step]
  const visible = useMemo(
    () => NODES.filter((n) => !OPTIONAL.includes(n) || events.some((e) => nodeOf(e) === n)),
    [events],
  )
  const row = visible.length > 7 ? WIDE_ROW : ROW
  const currentNode = current ? nodeOf(current) : undefined
  const verdict = detail?.run.verdict as Verdict | undefined

  return (
    // Laid out by the width of the container, not of the window (the sidebar takes its part).
    <section className="@container h-full min-h-0">
    <div className="flex flex-col gap-4 p-6 @[52rem]:h-full @[52rem]:flex-row">
      <aside className="flex max-h-52 w-full shrink-0 flex-col rounded-lg border border-border bg-surface @[52rem]:max-h-none @[52rem]:w-60 @[80rem]:w-72">
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <h2 className="text-sm font-semibold">{t('flow.runs')}</h2>
          <button
            type="button"
            onClick={() => setLive((l) => !l)}
            aria-pressed={live}
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${
              live ? 'border-danger/50 text-danger' : 'border-border text-muted'
            }`}
          >
            <Radio aria-hidden size={12} className={live ? 'animate-pulse' : ''} />
            {t('flow.live')}
          </button>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {(runs.data ?? []).length === 0 && <li className="p-3 text-sm text-muted">{t('flow.noRuns')}</li>}
          {(runs.data ?? []).map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => {
                  setLive(false)
                  void open(r.id, true)
                }}
                className={`w-full border-b border-border px-3 py-2 text-left text-xs hover:bg-surface-2 ${
                  r.id === selected ? 'bg-accent/10' : ''
                }`}
              >
                <div className="flex items-center gap-2">
                  <VerdictBadge verdict={r.verdict} compact />
                  <span className="tabular-nums text-muted">{r.latency_ms.toFixed(1)} ms</span>
                </div>
                <div className="mt-1 text-muted">
                  {t(`lab.source_${r.source}`, { defaultValue: r.source })} · {r.agent_id} ·{' '}
                  {new Date(r.started_utc).toLocaleTimeString(i18n.language)}
                </div>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <div className="@container min-w-0 flex-1 space-y-4 @[52rem]:overflow-y-auto">
        <header className="flex flex-wrap items-center gap-3">
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <Workflow aria-hidden size={22} />
            {t('flow.title')}
          </h1>
          {detail && (
            <code className="text-xs text-muted" title={detail.run.id}>
              {detail.run.id.slice(0, 8)}…
            </code>
          )}
          {detail && (
            <div className="ml-auto flex items-center gap-1" role="group" aria-label={t('flow.controls')}>
              <Ctl label={t('flow.first')} onClick={() => { setPlaying(false); setStep(0) }}><SkipBack size={14} /></Ctl>
              <Ctl label={t('flow.prev')} onClick={() => { setPlaying(false); setStep((s) => Math.max(0, s - 1)) }}><ChevronLeft size={14} /></Ctl>
              <Ctl
                label={playing ? t('flow.pause') : t('flow.play')}
                onClick={() => {
                  if (!playing && step >= events.length - 1) setStep(0)
                  setPlaying((p) => !p)
                }}
              >
                {playing ? <Pause size={14} /> : <Play size={14} />}
              </Ctl>
              <Ctl label={t('flow.next')} onClick={() => { setPlaying(false); setStep((s) => Math.min(events.length - 1, s + 1)) }}><ChevronRight size={14} /></Ctl>
              <Ctl label={t('flow.last')} onClick={() => { setPlaying(false); setStep(events.length - 1) }}><SkipForward size={14} /></Ctl>
              <select
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
                aria-label={t('flow.speed')}
                className="ml-1 rounded-md border border-border bg-surface px-1.5 py-1 text-xs"
              >
                {SPEEDS.map((s) => (
                  <option key={s} value={s}>
                    {s.toLocaleString(i18n.language)}×
                  </option>
                ))}
              </select>
            </div>
          )}
        </header>
        <p className="text-sm text-muted">{t('flow.intro')}</p>

        {!detail ? (
          <p className="card p-5 text-sm text-muted">{t('flow.pick')}</p>
        ) : (
          <>
            <ol className={`flex flex-col gap-1.5 px-1.5 py-1.5 ${row.list}`} aria-label={t('flow.pipeline')}>
              {visible.map((n, i) => {
                const evs = reached.get(n)
                const isCurrent = currentNode === n
                const found = evs?.reduce((a, e) => a + Number(e.payload.findings ?? 0), 0) ?? 0
                const us = evs?.reduce((a, e) => a + (e.duration_us ?? 0), 0) ?? 0
                const blockedHere = n === 'S4' && evs && verdict && verdict !== 'ALLOW'
                const tone = !evs
                  ? 'border-border text-muted opacity-50'
                  : blockedHere
                    ? 'border-danger bg-danger/10 text-text'
                    : found > 0
                      ? 'border-warn bg-warn/10 text-text'
                      : 'border-ok/60 bg-ok/5 text-text'
                const next = visible[i + 1]
                // While the run is replayed, the link into the current node carries a moving
                // packet; links already passed stay lit (a paused view does not move).
                const linkState =
                  next === undefined
                    ? null
                    : playing && next === currentNode
                      ? 'active'
                      : reached.has(next)
                        ? 'done'
                        : 'idle'
                return (
                  <li key={n} className="flex min-w-0 flex-1 items-center" data-node={n}>
                    <button
                      type="button"
                      onClick={() => {
                        setPlaying(false)
                        const idx = events.findIndex((e) => nodeOf(e) === n)
                        if (idx >= 0) setStep(idx)
                      }}
                      className={`flow-node flex min-w-0 flex-1 items-baseline gap-3 rounded-lg border-2 px-2.5 py-2 text-left transition-[border-color,background-color,opacity,transform,box-shadow] duration-300 ${row.node} ${tone} ${
                        isCurrent ? 'flow-node-current ring-2 ring-accent' : ''
                      } ${OPTIONAL.includes(n) ? 'border-dashed' : ''}`}
                    >
                      <div className="text-sm font-semibold [overflow-wrap:anywhere]">{t(`flow.node_${n}`)}</div>
                      <div className="text-xs text-muted">
                        {!evs ? '—' : n === 'S4' && verdict ? verdict : found > 0 ? t('flow.findings', { n: found }) : '✓'}
                      </div>
                      {evs && us > 0 && <div className="text-[10px] tabular-nums text-muted">{(us / 1000).toFixed(2)} ms</div>}
                    </button>
                    {linkState && (
                      <span
                        aria-hidden
                        data-link={linkState}
                        className={`flow-link mx-1 hidden w-5 shrink-0 ${row.link} ${linkState === 'active' ? 'flow-link-active' : ''} ${
                          linkState === 'done' ? 'flow-link-done' : ''
                        }`}
                      />
                    )}
                  </li>
                )
              })}
            </ol>

            <div className="grid grid-cols-1 gap-4 @[43.75rem]:grid-cols-[minmax(0,1fr)_20rem]">
              <div className="card min-w-0 p-4">
                <div className="flex flex-wrap items-center justify-between gap-x-3 text-sm">
                  <span className="font-semibold">
                    {t('flow.step', { n: step + 1, total: events.length })}: {current?.stage} · {current?.type}
                  </span>
                  {current && (
                    <span className="text-xs text-muted">
                      #{current.seq} · {new Date(current.ts_utc).toLocaleTimeString(i18n.language)}
                    </span>
                  )}
                </div>
                <pre className="mt-2 max-h-80 overflow-auto rounded bg-surface-2 p-3 text-xs whitespace-pre-wrap break-words">
                  {current ? JSON.stringify(current.payload, null, 2) : ''}
                </pre>
                {current && (
                  <p className="mt-2 truncate text-[10px] text-muted" title={current.hash}>
                    SHA-256 {current.hash}
                  </p>
                )}
              </div>
              <div className="card min-w-0 space-y-3 p-4 text-sm">
                <div className="flex items-center gap-2">
                  <VerdictBadge verdict={detail.run.verdict} />
                </div>
                <div className="text-xs text-muted">
                  {t('flow.score')}: {detail.run.score.toFixed(2)} · {detail.run.latency_ms.toFixed(2)} ms ·{' '}
                  {detail.run.policy_version}
                </div>
                {detail.run.findings.length > 0 && (
                  <ul className="space-y-1 text-xs">
                    {detail.run.findings.map((f, i) => (
                      <li key={i} className="rounded border border-border px-2 py-1">
                        <span className="font-medium">{f.stage}</span> · {t(`detector.${f.detector}`, f.detector)}
                        {f.rule_id && <code className="ml-1 [overflow-wrap:anywhere]">{f.rule_id}</code>} · {f.score.toFixed(2)}
                        {f.fragment && <span className="block break-words text-muted">„{f.fragment}”</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
    </section>
  )
}

function Ctl({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="rounded-md border border-border p-1.5 hover:bg-surface-2"
    >
      {children}
    </button>
  )
}
