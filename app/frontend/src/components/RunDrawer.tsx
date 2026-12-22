import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { RunSummary } from '../lib/api'
import { explainKey } from '../lib/explain'
import { flowLink } from '../screens/registry'
import { FindingsList } from './FindingsList'
import { Drawer } from './ui/Drawer'
import { VerdictBadge } from './VerdictBadge'

/** Everything SPIA recorded about one decision. */
export function RunDrawer({ analysis: a, open, onClose }: { analysis: RunSummary; open: boolean; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  return (
    <Drawer open={open} onClose={onClose} title={t('decision.drawerTitle')}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <VerdictBadge verdict={a.verdict} />
          <a href={flowLink(a.id)} className="text-xs font-medium text-accent underline">
            {t('decision.openFlow')}
          </a>
        </div>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-xs">
          <Row name={t('decision.scoreName')}>{a.score.toFixed(2)}</Row>
          <Row name={t('decision.duration')}>{t('decision.latency', { ms: a.latency_ms.toFixed(1) })}</Row>
          <Row name={t('decision.source')}>
            {t(`lab.source_${a.source}`, a.source)} · {t(`decision.trust_${a.trust}`, a.trust)}
          </Row>
          <Row name={t('decision.time')}>{new Date(a.started_utc).toLocaleString(i18n.language)}</Row>
          <Row name={t('decision.policyName')}>{a.policy_version}</Row>
          <Row name={t('decision.run')}>
            <code className="break-all">{a.id}</code>
          </Row>
        </dl>
        {a.explanation.length > 0 && (
          <Part title={t('decision.why')}>
            <ul className="list-disc space-y-0.5 pl-5 text-xs">
              {a.explanation.map((key) => (
                <li key={key}>{t(explainKey(key), key)}</li>
              ))}
            </ul>
          </Part>
        )}
        {a.findings.length > 0 && (
          <Part title={t('decision.findings')}>
            <FindingsList findings={a.findings} />
          </Part>
        )}
        {a.stages.length > 0 && (
          <Part title={t('decision.stages')}>
            <table className="w-full text-xs">
              <thead className="text-left text-muted">
                <tr>
                  <th className="py-1 font-medium">{t('decision.stage')}</th>
                  <th className="text-right font-medium">{t('decision.duration')}</th>
                  <th className="text-right font-medium">{t('decision.count')}</th>
                  <th className="text-right font-medium">{t('decision.scoreName')}</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {a.stages.map((s, i) => (
                  <tr key={`${s.stage}-${i}`} className="border-t border-border">
                    <td className="py-1">{s.stage}</td>
                    <td className="text-right">{(s.duration_us / 1000).toFixed(2)} ms</td>
                    <td className="text-right">{s.findings}</td>
                    <td className="text-right">{s.score.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Part>
        )}
      </div>
    </Drawer>
  )
}

function Row({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted">{name}</dt>
      <dd>{children}</dd>
    </>
  )
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1 text-xs font-semibold">{title}</h3>
      {children}
    </section>
  )
}
