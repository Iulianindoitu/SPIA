import { ShieldAlert } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { OVERRIDE_CONFIRM_SCORE } from '../lib/api'

const REASON_MIN = 10
const CONFIRM_WORDS = new Set(['EXECUTĂ', 'EXECUTA', 'EXECUTE'])

/**
 * CM-10 (ARCHITECTURE §5.4): the administrator sends ONE blocked message to the model anyway.
 * A reason is required, and a near-certain attack also needs the typed confirmation word.
 * Only the UI can do this; the text of the message can never trigger it.
 */
export function OverrideForm({
  score,
  disabled,
  onSubmit,
}: {
  score: number
  disabled: boolean
  onSubmit: (reason: string, confirm: string) => Promise<void>
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const needsConfirm = score >= OVERRIDE_CONFIRM_SCORE
  const word = t('override.confirmWord')
  const valid =
    reason.trim().length >= REASON_MIN &&
    (!needsConfirm || CONFIRM_WORDS.has(confirm.trim().toUpperCase()))

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={disabled}
        className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-danger/50 px-2.5 py-1 text-xs font-medium text-danger hover:bg-danger/10 disabled:opacity-50"
      >
        <ShieldAlert aria-hidden size={13} />
        {t('override.button')}
      </button>
    )
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!valid || busy) return
    setBusy(true)
    try {
      await onSubmit(reason.trim(), confirm.trim().toUpperCase())
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      onSubmit={(e) => void submit(e)}
      aria-label={t('override.title')}
      className="mt-2 space-y-2 rounded-lg border border-danger/50 bg-danger/5 p-3 text-xs"
    >
      <p className="flex items-center gap-1.5 font-semibold text-danger">
        <ShieldAlert aria-hidden size={14} />
        {t('override.title')}
      </p>
      <p className="text-muted">{t('override.warning')}</p>
      <label className="block">
        <span className="font-medium">{t('override.reason')}</span>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={500}
          rows={2}
          className="mt-1 w-full resize-none rounded-md border border-border bg-surface px-2 py-1 text-sm"
        />
        <span className="text-muted">{t('override.reasonHint', { min: REASON_MIN })}</span>
      </label>
      {needsConfirm && (
        <label className="block">
          <span className="font-medium">{t('override.confirmLabel', { word })}</span>
          <input
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            maxLength={20}
            autoComplete="off"
            className="mt-1 w-full rounded-md border border-border bg-surface px-2 py-1 font-mono text-sm"
          />
        </label>
      )}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={() => setOpen(false)}
          disabled={busy}
          className="rounded-md border border-border px-2.5 py-1"
        >
          {t('override.cancel')}
        </button>
        <button
          type="submit"
          disabled={!valid || busy || disabled}
          className="rounded-md bg-danger px-2.5 py-1 font-medium text-white disabled:opacity-50"
        >
          {t('override.submit')}
        </button>
      </div>
    </form>
  )
}
