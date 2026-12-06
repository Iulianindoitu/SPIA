import { Clock, ShieldAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { ToolCallView } from '../lib/api'
import { useReason } from '../lib/reasons'
import { VerdictBadge } from './VerdictBadge'

const RISK_STYLE: Record<string, string> = {
  read: 'border-ok/40 text-ok',
  write: 'border-warn/40 text-warn',
  external: 'border-danger/40 text-danger',
}

/** A tool call with its decision and the reasons (RF28: the explanation is always shown). */
export function ToolCallCard({ call, children }: { call: ToolCallView; children?: React.ReactNode }) {
  const { t, i18n } = useTranslation()
  const reason = useReason()
  const args = JSON.stringify(call.args, null, 2)
  return (
    <article className="animate-fade-up rounded-lg border border-border bg-surface p-4">
      <header className="flex flex-wrap items-center gap-2">
        <ShieldAlert aria-hidden size={16} className="text-muted" />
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
        <span className="ml-auto text-xs text-muted">
          {new Date(call.created_utc).toLocaleString(i18n.language)}
        </span>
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
      <details className="mt-2 text-xs">
        <summary className="cursor-pointer text-muted">{t('approvals.args')}</summary>
        <pre className="mt-1 max-h-60 overflow-auto rounded bg-surface-2 p-2 whitespace-pre-wrap break-words">
          {args}
        </pre>
      </details>
      {call.state === 'pending' && call.expires_utc && (
        <p className="mt-2 flex items-center gap-1 text-xs text-warn">
          <Clock aria-hidden size={12} />
          {t('approvals.expires', { time: new Date(call.expires_utc).toLocaleTimeString(i18n.language) })}
        </p>
      )}
      {call.state !== 'pending' && call.decided_utc && (
        <p className="mt-2 text-xs text-muted">
          {t(`approvals.state_${call.state}`)} · {t(`approvals.by_${call.decided_by ?? 'admin'}`)}
          {call.comment ? ` · „${call.comment}”` : ''}
        </p>
      )}
      {children}
    </article>
  )
}
