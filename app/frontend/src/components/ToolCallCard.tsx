import { Clock, ShieldAlert } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { api, type ContextView, type ToolCallView } from '../lib/api'
import { formatAgo } from '../lib/format'
import { useReason } from '../lib/reasons'
import { flowLink } from '../screens/registry'
import { JsonView } from './JsonView'
import { Skeleton } from './ui/Skeleton'
import { VerdictBadge } from './VerdictBadge'

const RISK_STYLE: Record<string, string> = {
  read: 'border-ok/40 text-ok',
  write: 'border-warn/40 text-warn',
  external: 'border-danger/40 text-danger',
}

/** A tool call with its decision and the reasons (RF28: the explanation is always shown).
 *  `select` goes before the name (a checkbox), `children` at the end (the buttons). */
export function ToolCallCard({ call, select, children }: { call: ToolCallView; select?: ReactNode; children?: ReactNode }) {
  const { t, i18n } = useTranslation()
  const reason = useReason()
  const pending = call.state === 'pending'
  return (
    <article className="animate-fade-up card card-hover p-4">
      <header className="flex flex-wrap items-center gap-2">
        {select ?? <ShieldAlert aria-hidden size={16} className="text-muted" />}
        <code className="text-sm font-semibold">{call.tool}</code>
        {call.risk && (
          <span className={`rounded-full border px-2 py-0.5 text-xs ${RISK_STYLE[call.risk]}`}>
            {t(`tg.riskName.${call.risk}`)}
          </span>
        )}
        <VerdictBadge verdict={call.verdict} compact />
        {call.deceived && (
          <span className="rounded-full border border-review/50 bg-review/10 px-2 py-0.5 text-xs text-review">
            {t('approvals.deceived')}
          </span>
        )}
        <span className="text-xs text-muted">
          {t('approvals.agent')}: <code>{call.agent_id}</code> · {t(`tg.taint.${call.taint}`)}
        </span>
        <time
          dateTime={call.created_utc}
          title={new Date(call.created_utc).toLocaleString(i18n.language)}
          className="ml-auto text-xs text-muted"
        >
          {formatAgo(call.created_utc, i18n.language)}
        </time>
      </header>
      <ul className="mt-2 list-inside list-disc space-y-0.5 text-sm">
        {call.reasons.map((r) => (
          <li key={r}>{reason(r)}</li>
        ))}
        {call.schema_errors.map((e) => (
          <li key={e} className="text-danger">
            <code className="text-xs">{e}</code>
          </li>
        ))}
      </ul>
      {call.findings.length > 0 && (
        <ul className="mt-2 space-y-1 text-xs">
          {call.findings.map((f, i) => (
            <li key={i} className="rounded border border-danger/30 bg-danger/5 px-2 py-1">
              <span className="font-medium">{t(`detector.${f.detector}`, f.detector)}</span>
              {f.rule_id && <code className="ml-1">{f.rule_id}</code>} · {f.score.toFixed(2)}
              {f.fragment && <span className="block break-words text-muted">„{f.fragment}”</span>}
            </li>
          ))}
        </ul>
      )}
      {/* What is being approved must be read before the decision: open while it waits. */}
      <details className="mt-2 text-xs" open={pending}>
        <summary className="cursor-pointer text-muted">{t('approvals.args')}</summary>
        <div className="mt-1">
          <JsonView value={call.args} />
        </div>
      </details>
      {call.context_ids.length > 0 && <CallContext callId={call.id} count={call.context_ids.length} />}
      {pending && call.expires_utc && (
        <p className="mt-2 flex items-center gap-1 text-xs text-warn">
          <Clock aria-hidden size={12} />
          {t('approvals.expires', { time: new Date(call.expires_utc).toLocaleTimeString(i18n.language) })}
        </p>
      )}
      {!pending && call.decided_utc && (
        <p className="mt-2 text-xs text-muted">
          {t(`approvals.state_${call.state}`)} · {t(`approvals.by_${call.decided_by ?? 'admin'}`)} ·{' '}
          {new Date(call.decided_utc).toLocaleString(i18n.language)}
          {call.comment ? ` · „${call.comment}”` : ''}
        </p>
      )}
      {children}
    </article>
  )
}

/** Where the agent's context came from. SPIA keeps the origin and the decision of each piece,
 *  not its text; "Flow" shows what was found in it. Asked for when opened. */
function CallContext({ callId, count }: { callId: string; count: number }) {
  const { t } = useTranslation()
  const [items, setItems] = useState<ContextView[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [opened, setOpened] = useState(false)
  const load = () => {
    setOpened(true)
    if (items) return
    setFailed(false)
    api.callContext(callId).then(setItems, () => setFailed(true))
  }
  return (
    <details className="mt-2 text-xs" onToggle={(e) => e.currentTarget.open && load()}>
      <summary className="cursor-pointer text-muted">{t('approvals.context', { count })}</summary>
      {!opened ? null : failed ? (
        <p role="alert" className="mt-1 text-danger">
          {t('approvals.contextFailed')}
        </p>
      ) : items === null ? (
        <Skeleton className="mt-1 h-6" count={Math.min(count, 3)} />
      ) : (
        <ul className="mt-1 space-y-1">
          {items.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2 rounded-md border border-border px-2 py-1">
              <span className="font-medium">{t(`lab.source_${c.source}`, c.source)}</span>
              <VerdictBadge verdict={c.verdict} compact />
              <span className="text-muted">
                {t(`decision.trust_${c.trust}`, c.trust)} · {t('decision.score', { score: c.score.toFixed(2) })} ·{' '}
                {t('approvals.chars', { count: c.chars })}
              </span>
              {c.run_id && (
                <a href={flowLink(c.run_id)} className="ml-auto font-medium text-accent underline">
                  {t('decision.openFlow')}
                </a>
              )}
            </li>
          ))}
          {items.length < count && <li className="text-warn">{t('approvals.contextUnknown', { count: count - items.length })}</li>}
        </ul>
      )}
    </details>
  )
}
