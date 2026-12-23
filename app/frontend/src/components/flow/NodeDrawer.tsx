import { useTranslation } from 'react-i18next'

import type { AuditEvent, RunSummary } from '../../lib/api'
import { explainKey } from '../../lib/explain'
import { FindingsList } from '../FindingsList'
import { Drawer } from '../ui/Drawer'
import { VerdictBadge } from '../VerdictBadge'
import { type NodeId, nodeOf } from './nodes'

interface Props {
  node: NodeId | null
  run: RunSummary
  events: AuditEvent[]
  onClose: () => void
}

/** One stage: what it found, and its events exactly as they are in the log. */
export function NodeDrawer({ node, run, events, onClose }: Props) {
  const { t, i18n } = useTranslation()
  const own = node ? events.filter((e) => nodeOf(e) === node) : []
  const findings = run.findings.filter((f) => f.stage === node)
  return (
    <Drawer open={node !== null} onClose={onClose} title={node && `${t(`flow.node_${node}`)} · ${t(`flow.help_${node}`)}`}>
      <div className="space-y-4">
        {node === 'S4' && (
          <div className="space-y-2 text-xs">
            <VerdictBadge verdict={run.verdict} />
            <p>
              {t('flow.score')}: {run.score.toFixed(2)} · {run.policy_version}
            </p>
            <ul className="list-disc space-y-0.5 pl-5">
              {run.explanation.map((key) => (
                <li key={key}>{t(explainKey(key), key)}</li>
              ))}
            </ul>
          </div>
        )}
        {findings.length > 0 && <FindingsList findings={findings} />}
        {own.map((e) => (
          <section key={e.seq}>
            <h3 className="flex flex-wrap justify-between gap-x-3 text-xs">
              <span className="font-semibold">
                #{e.seq} · {e.stage} · {e.type}
              </span>
              <span className="text-muted">
                {new Date(e.ts_utc).toLocaleString(i18n.language)}
                {e.duration_us != null && ` · ${(e.duration_us / 1000).toFixed(2)} ms`}
              </span>
            </h3>
            <pre className="mt-1 rounded bg-surface-2 p-3 text-xs break-words whitespace-pre-wrap">
              {JSON.stringify(e.payload, null, 2)}
            </pre>
            <p className="mt-1 text-[11px] break-all text-muted">SHA-256 {e.hash}</p>
          </section>
        ))}
      </div>
    </Drawer>
  )
}
