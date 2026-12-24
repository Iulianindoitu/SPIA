import { ChevronLeft, ChevronRight, Pause, Play, Radio, SkipBack, SkipForward, Workflow } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { FindingsList } from '../components/FindingsList'
import { NodeDrawer } from '../components/flow/NodeDrawer'
import type { NodeId } from '../components/flow/nodes'
import { Timeline } from '../components/flow/Timeline'
import { EmptyState } from '../components/ui/EmptyState'
import { IconButton } from '../components/ui/IconButton'
import { Skeleton } from '../components/ui/Skeleton'
import { VerdictBadge } from '../components/VerdictBadge'
import { usePolling } from '../hooks/usePolling'
import { api, type AuditEvent, type RunSummary } from '../lib/api'
import { hashParam } from './registry'

const SPEEDS = [0.5, 1, 2, 4]
const STEP_MS = 900

/** Flow view (RF26, RNF26): the real stages of a run, replayed step by step from the log.
 *  `#/flow/<run id>` opens that run. */
export function FlowScreen() {
  const { t, i18n } = useTranslation()
  const [selected, setSelected] = useState<string | null>(null)
  const [live, setLive] = useState(() => hashParam(window.location.hash) === null)
  const [detail, setDetail] = useState<{ run: RunSummary; events: AuditEvent[] } | null>(null)
  const [failed, setFailed] = useState(false)
  const [step, setStep] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [node, setNode] = useState<NodeId | null>(null)
  const follow = useRef({ live, selected: null as string | null })
  useEffect(() => {
    follow.current.live = live
  }, [live])

  const open = useCallback(async (id: string, autoplay: boolean) => {
    const before = follow.current.selected
    follow.current.selected = id // at once: the next poll must not open another run
    try {
      const d = await api.run(id)
      if (follow.current.selected !== id) return // a later choice won
      setSelected(id)
      setDetail(d)
      setFailed(false)
      setNode(null)
      setStep(autoplay ? 0 : d.events.length - 1)
      setPlaying(autoplay)
    } catch {
      if (follow.current.selected !== id) return
      follow.current.selected = before
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    const fromHash = () => {
      const id = hashParam(window.location.hash)
      if (!id) return
      setLive(false)
      void open(id, false)
    }
    fromHash()
    window.addEventListener('hashchange', fromHash)
    return () => window.removeEventListener('hashchange', fromHash)
  }, [open])

  // Live: every new read checks for a newer run and plays it as soon as it appears.
  const fetchRuns = useCallback(async () => {
    const list = await api.runs(40)
    const newest = list[0]?.id
    const { live: following, selected: current } = follow.current
    const linked = hashParam(window.location.hash) !== null
    if (newest && newest !== current && (following || (current === null && !linked))) void open(newest, following)
    return list
  }, [open])
  const runs = usePolling(fetchRuns, 2000, 'log')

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

  const go = (to: number) => {
    setPlaying(false)
    setStep(Math.max(0, Math.min(last, to)))
  }
  const current = events[step]
  const position = `${t('flow.step', { n: step + 1, total: events.length })}: ${current?.stage} · ${current?.type}`

  return (
    // Laid out by the width of the container, not of the window (the sidebar takes its part).
    <section className="@container h-full min-h-0">
      <div className="flex flex-col gap-4 p-6 @[52rem]:h-full @[52rem]:flex-row">
        <aside className="card flex max-h-52 w-full shrink-0 flex-col overflow-hidden @[52rem]:max-h-none @[52rem]:w-60 @[80rem]:w-72">
          <div className="flex items-center justify-between border-b border-border px-3 py-2">
            <h2 className="text-sm font-semibold">{t('flow.runs')}</h2>
            <button
              type="button"
              onClick={() => setLive((l) => !l)}
              aria-pressed={live}
              className={`ui-interactive inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${
                live ? 'border-danger/50 text-danger' : 'border-border text-muted'
              }`}
            >
              <Radio aria-hidden size={12} className={live ? 'animate-pulse' : ''} />
              {t('flow.live')}
            </button>
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto">
            {!runs.data && runs.loading && (
              <li className="p-3">
                <Skeleton className="h-12" count={3} />
              </li>
            )}
            {runs.data?.length === 0 && <li className="p-3 text-sm text-muted">{t('flow.noRuns')}</li>}
            {(runs.data ?? []).map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  aria-current={r.id === selected ? 'true' : undefined}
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
          <p className="text-sm text-muted">{t('flow.intro')}</p>
          {failed && (
            <p role="alert" className="text-sm text-danger">
              {t('flow.openFailed')}
            </p>
          )}
          {!detail ? (
            runs.data?.length === 0 ? (
              <div className="card">
                <EmptyState icon={Workflow} title={t('flow.noRuns')} message={t('flow.noRunsHint')} />
              </div>
            ) : (
              !failed && <Skeleton className="h-14" count={6} />
            )
          ) : (
            <>
              <div className="card space-y-2 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
                  <span className="font-semibold">{position}</span>
                  <div className="flex items-center gap-1" role="group" aria-label={t('flow.controls')}>
                    <Ctl icon={SkipBack} label={t('flow.first')} onClick={() => go(0)} />
                    <Ctl icon={ChevronLeft} label={t('flow.prev')} onClick={() => go(step - 1)} />
                    <Ctl
                      icon={playing ? Pause : Play}
                      label={playing ? t('flow.pause') : t('flow.play')}
                      onClick={() => {
                        if (!playing && step >= last) setStep(0)
                        setPlaying((p) => !p)
                      }}
                    />
                    <Ctl icon={ChevronRight} label={t('flow.next')} onClick={() => go(step + 1)} />
                    <Ctl icon={SkipForward} label={t('flow.last')} onClick={() => go(last)} />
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
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, last)}
                  value={step}
                  onChange={(e) => go(Number(e.target.value))}
                  aria-label={t('flow.slider')}
                  aria-valuetext={position}
                  className="block w-full accent-(--accent)"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 @[43.75rem]:grid-cols-[minmax(0,1fr)_18rem]">
                <Timeline
                  events={events}
                  verdict={detail.run.verdict}
                  step={step}
                  playing={playing}
                  onOpen={(n) => {
                    setPlaying(false)
                    setLive(false) // a new run must not replace what is being read
                    setNode(n)
                  }}
                  onPlayFrom={(from) => {
                    setStep(from)
                    setPlaying(from < last)
                  }}
                />
                <div className="card min-w-0 space-y-3 self-start p-4 text-sm">
                  <VerdictBadge verdict={detail.run.verdict} />
                  <div className="text-xs text-muted">
                    {t('flow.score')}: {detail.run.score.toFixed(2)} · {detail.run.latency_ms.toFixed(2)} ms ·{' '}
                    {detail.run.policy_version}
                    <code className="mt-1 block break-all">{detail.run.id}</code>
                  </div>
                  {detail.run.findings.length > 0 && <FindingsList findings={detail.run.findings} />}
                </div>
              </div>
              <NodeDrawer node={node} run={detail.run} events={events} onClose={() => setNode(null)} />
            </>
          )}
        </div>
      </div>
    </section>
  )
}

function Ctl({ icon, label, onClick }: { icon: typeof Play; label: string; onClick: () => void }) {
  return <IconButton icon={icon} label={label} title={label} variant="secondary" size="sm" onClick={onClick} />
}
