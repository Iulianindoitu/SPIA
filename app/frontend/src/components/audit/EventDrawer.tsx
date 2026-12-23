import { type ReactNode, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { api, type AuditEvent, type RunSummary } from '../../lib/api'
import { flowLink } from '../../screens/registry'
import { FindingsList } from '../FindingsList'
import { JsonView } from '../JsonView'
import { Drawer } from '../ui/Drawer'
import { Skeleton } from '../ui/Skeleton'
import { VerdictBadge } from '../VerdictBadge'

/** Tool calls, their approval and the check of an agent's answer have an id of their own: there is
 *  no analysed message behind it, so nothing to ask for and nothing that was deleted. */
const ownId = (e: AuditEvent) => e.stage === 'TG' || e.type === 'output_check' || e.type === 'agent_quarantined'

/** Everything recorded in one event, and the decision it belongs to. */
export function EventDrawer({ event, onClose }: { event: AuditEvent | null; onClose: () => void }) {
  const { t } = useTranslation()
  return (
    <Drawer open={event !== null} onClose={onClose} title={event && t('audit.eventTitle', { seq: event.seq })}>
      {event && <Details key={event.seq} event={event} />}
    </Drawer>
  )
}

function Details({ event: e }: { event: AuditEvent }) {
  const { t, i18n } = useTranslation()
  const rows: [string, ReactNode][] = [
    [t('audit.time'), new Date(e.ts_utc).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'medium' })],
    [t('audit.stage'), <code key="s">{e.stage}</code>],
    [t('audit.type'), e.type],
    ...(e.duration_us === null
      ? []
      : [[t('decision.duration'), t('decision.latency', { ms: (e.duration_us / 1000).toFixed(2) })] as [string, ReactNode]]),
    [t('audit.hash'), <code key="h" className="break-all">{e.hash}</code>],
  ]
  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-xs">
        {rows.map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="text-muted">{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <section>
        <h3 className="mb-1 text-xs font-semibold">{t('audit.details')}</h3>
        <JsonView value={e.payload} />
      </section>
      {e.run_id && (ownId(e) ? <p className="text-xs text-muted">{t('audit.noRun')}</p> : <Run id={e.run_id} />)}
    </div>
  )
}

function Run({ id }: { id: string }) {
  const { t } = useTranslation()
  const [run, setRun] = useState<RunSummary | 'gone' | null>(null)
  useEffect(() => {
    let alive = true
    api.run(id).then(
      (r) => alive && setRun(r.run),
      () => alive && setRun('gone'),
    )
    return () => {
      alive = false
    }
  }, [id])
  if (run === null) return <Skeleton className="h-8" count={2} />
  if (run === 'gone') return <p className="text-xs text-muted">{t('audit.runGone')}</p>
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <VerdictBadge verdict={run.verdict} />
        <a href={flowLink(run.id)} className="text-xs font-medium text-accent underline">
          {t('decision.openFlow')}
        </a>
      </div>
      {run.findings.length > 0 && <FindingsList findings={run.findings} />}
    </section>
  )
}
