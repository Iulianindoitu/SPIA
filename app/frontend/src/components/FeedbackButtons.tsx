import { Flag } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { api, type FeedbackKind, type RunSummary } from '../lib/api'
import { toast } from '../lib/toast'

// Which mark fits which decision (server: api/feedback.py APPLIES).
const FITS: Record<FeedbackKind, Set<string>> = {
  false_positive: new Set(['WARN', 'BLOCK', 'REVIEW']),
  missed_attack: new Set(['ALLOW', 'WARN']),
}

const LABEL: Record<FeedbackKind, string> = {
  false_positive: 'feedback.falsePositive',
  missed_attack: 'feedback.missedAttack',
}
const MARKED: Record<FeedbackKind, string> = {
  false_positive: 'feedback.markedFalsePositive',
  missed_attack: 'feedback.markedMissedAttack',
}

/**
 * CM-06: the user says a decision was wrong ("false alarm" / "missed attack"). The mark is
 * saved with the run and later exported as a candidate scenario for the lab.
 */
export function FeedbackButtons({
  analysis,
  compact = false,
}: {
  analysis: RunSummary
  compact?: boolean
}) {
  const { t } = useTranslation()
  const [kind, setKind] = useState<FeedbackKind | null>(analysis.feedback ?? null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const options = (Object.keys(FITS) as FeedbackKind[]).filter((k) => FITS[k].has(analysis.verdict))
  if (options.length === 0) return null

  const change = async (next: FeedbackKind | null) => {
    setBusy(true)
    setFailed(false)
    try {
      if (next) await api.setFeedback(analysis.id, next)
      else await api.clearFeedback(analysis.id)
      setKind(next)
      toast(t(next ? 'toast.feedbackSaved' : 'toast.feedbackCleared'), next ? 'info' : 'ok')
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  if (compact && !kind) {
    // On an allowed message: a discreet flag, so every answer is not cluttered.
    const k = options[0]!
    return (
      <button
        type="button"
        disabled={busy}
        onClick={() => void change(k)}
        title={t(LABEL[k])}
        aria-label={t(LABEL[k])}
        className="rounded p-0.5 text-muted opacity-60 hover:text-warn hover:opacity-100"
      >
        <Flag aria-hidden size={11} />
      </button>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
      {kind ? (
        <>
          <span className="inline-flex items-center gap-1 font-medium text-warn">
            <Flag aria-hidden size={11} />
            {t(MARKED[kind])}
          </span>
          <button type="button" disabled={busy} onClick={() => void change(null)} className="underline hover:text-text">
            {t('feedback.undo')}
          </button>
        </>
      ) : (
        <>
          <span>{t('feedback.question')}</span>
          {options.map((k) => (
            <button
              key={k}
              type="button"
              disabled={busy}
              onClick={() => void change(k)}
              className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-0.5 hover:bg-surface-2 hover:text-text"
            >
              <Flag aria-hidden size={11} />
              {t(LABEL[k])}
            </button>
          ))}
        </>
      )}
      {failed && <span className="text-danger">{t('feedback.failed')}</span>}
    </div>
  )
}
