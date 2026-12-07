import { ChevronDown, ChevronUp, EyeOff } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { RunSummary } from '../lib/api'
import { explainKey } from '../lib/explain'
import { FeedbackButtons } from './FeedbackButtons'
import { VerdictBadge } from './VerdictBadge'

const RESTRICTIVE = new Set(['WARN', 'BLOCK', 'REVIEW', 'ERROR'])

/**
 * Explains a SPIA decision (RF15, RNF20): for every restrictive verdict the rule, the
 * detector and the suspicious fragment are always visible, without opening the log.
 */
export function DecisionCard({ analysis, blocked }: { analysis: RunSummary; blocked: boolean }) {
  const { t } = useTranslation()
  const restrictive = RESTRICTIVE.has(analysis.verdict)
  const [open, setOpen] = useState(restrictive)
  const meta = (
    <span className="text-[11px] text-muted">
      {t('decision.score', { score: analysis.score.toFixed(2) })} ·{' '}
      {t('decision.latency', { ms: analysis.latency_ms.toFixed(1) })}
    </span>
  )

  if (!restrictive && analysis.findings.length === 0) {
    return (
      <div className="mt-1 flex items-center justify-end gap-2">
        <VerdictBadge verdict={analysis.verdict} compact />
        {meta}
        <FeedbackButtons analysis={analysis} compact />
      </div>
    )
  }

  const tone =
    analysis.verdict === 'BLOCK'
      ? 'border-danger/50'
      : analysis.verdict === 'WARN'
        ? 'border-warn/50'
        : 'border-border'

  return (
    <div
      className={`verdict-card mt-2 rounded-lg border ${tone} bg-surface p-3 text-sm`}
      data-verdict={analysis.verdict}
      role="note"
    >
      <div className="flex flex-wrap items-center gap-2">
        <VerdictBadge verdict={analysis.verdict} />
        {analysis.findings[0] && (
          <span className="text-xs text-muted">
            {t(`category.${analysis.findings[0].category}`, analysis.findings[0].category)}
          </span>
        )}
        <span className="ml-auto">{meta}</span>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="rounded p-0.5 text-muted hover:text-text"
          aria-expanded={open}
          aria-label={open ? t('decision.hideDetails') : t('decision.details')}
        >
          {open ? <ChevronUp aria-hidden size={14} /> : <ChevronDown aria-hidden size={14} />}
        </button>
      </div>

      {analysis.shadow && restrictive && (
        <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-warn">
          <EyeOff aria-hidden size={12} />
          {t('decision.shadow', { verdict: analysis.verdict })}
        </p>
      )}
      {blocked && <p className="mt-2 text-xs font-medium text-danger">{t('decision.notSent')}</p>}
      <div className="mt-2">
        <FeedbackButtons analysis={analysis} />
      </div>

      {open && (
        <div className="mt-2 space-y-2">
          <ul className="list-disc space-y-0.5 pl-5 text-xs">
            {analysis.explanation.map((key) => (
              <li key={key}>{t(explainKey(key), key)}</li>
            ))}
          </ul>
          {analysis.findings.length > 0 && (
            <div>
              <h4 className="mb-1 text-xs font-medium text-muted">{t('decision.findings')}</h4>
              <ul className="space-y-1">
                {analysis.findings.map((f, i) => (
                  <li
                    key={`${f.rule_id ?? f.message_key}-${i}`}
                    className="rounded border border-border bg-surface-2 px-2 py-1 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-x-2">
                      <span className="font-medium">{t(`detector.${f.detector}`, f.detector)}</span>
                      {f.rule_id && <code className="text-muted">{f.rule_id}</code>}
                      <span className="text-muted">{f.score.toFixed(2)}</span>
                      {f.view !== 'text' && (
                        <span className="text-muted">{t('decision.view', { view: f.view })}</span>
                      )}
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
            </div>
          )}
          <p className="text-[11px] text-muted">
            {t('decision.policy', { version: analysis.policy_version })}
          </p>
        </div>
      )}
    </div>
  )
}

/** Highlights the suspicious spans inside the user's own message (original offsets). */
export function HighlightedText({ text, analysis }: { text: string; analysis?: RunSummary | null }) {
  const spans = (analysis?.findings ?? [])
    .filter((f) => f.span_start != null && f.span_end != null && f.view === 'text')
    .map((f) => [f.span_start as number, f.span_end as number] as const)
    .sort((a, b) => a[0] - b[0])
  if (spans.length === 0 || analysis?.verdict === 'ALLOW') return <>{text}</>

  const parts: ReactNode[] = []
  let pos = 0
  for (const [start, end] of spans) {
    if (end <= pos) continue
    const s = Math.max(start, pos)
    if (s > pos) parts.push(text.slice(pos, s))
    parts.push(
      <mark key={s} className="rounded bg-danger/30 px-0.5 text-inherit underline decoration-wavy">
        {text.slice(s, end)}
      </mark>,
    )
    pos = end
  }
  if (pos < text.length) parts.push(text.slice(pos))
  return <>{parts}</>
}
