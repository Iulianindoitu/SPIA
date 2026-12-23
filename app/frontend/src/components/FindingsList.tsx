import { useTranslation } from 'react-i18next'

import type { FindingView } from '../lib/api'

/** What the detectors found: detector, rule, score and the suspicious fragment. */
export function FindingsList({ findings }: { findings: FindingView[] }) {
  const { t } = useTranslation()
  return (
    <ul className="space-y-1">
      {findings.map((f, i) => (
        <li key={`${f.rule_id ?? f.message_key}-${i}`} className="rounded border border-border bg-surface-2 px-2 py-1 text-xs">
          <div className="flex flex-wrap items-center gap-x-2">
            <span className="font-medium">{t(`detector.${f.detector}`, f.detector)}</span>
            {f.rule_id && <code className="text-muted">{f.rule_id}</code>}
            <span className="text-muted">{f.score.toFixed(2)}</span>
            {f.view !== 'text' && <span className="text-muted">{t('decision.view', { view: f.view })}</span>}
          </div>
          {f.fragment && (
            <div className="mt-0.5 break-words">
              <span className="text-muted">{t('decision.fragment')}: </span>
              <mark className="rounded bg-danger/20 px-0.5 text-text">„{f.fragment}”</mark>
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}
