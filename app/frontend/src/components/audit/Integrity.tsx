import { CircleCheck, CircleX, ShieldCheck, ShieldQuestion } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { api, type AuditEvent, type AuditVerification, type SignatureReport } from '../../lib/api'
import { toast } from '../../lib/toast'
import { Button } from '../ui/Button'
import { EventDrawer } from './EventDrawer'

const SIGNATURE_TONE: Record<SignatureReport['state'], string> = {
  valid: 'text-ok',
  invalid: 'text-danger',
  none: 'text-muted',
  unavailable: 'text-warn',
  unknown_key: 'text-warn',
}
const AROUND = 2 // events shown on each side of the bad one

export function useVerification() {
  const { t } = useTranslation()
  const [result, setResult] = useState<AuditVerification | null>(null)
  const [busy, setBusy] = useState(false)
  const verify = async () => {
    setBusy(true)
    try {
      setResult(await api.verifyAudit())
    } catch {
      toast(t('errors.network'), 'danger', { key: 'network' })
    } finally {
      setBusy(false)
    }
  }
  return { result, busy, verify }
}

/** The answer in words: the chain, and separately the signatures (RNF13). */
export function VerificationText({ result: r }: { result: AuditVerification }) {
  const { t } = useTranslation()
  const s = r.signatures
  return (
    <div className="space-y-1 text-xs">
      <p role="status" className={r.ok ? 'text-ok' : 'text-danger'}>
        {r.ok ? t('audit.chainOk', { n: r.checked }) : t('audit.chainBad', { seq: r.first_bad_seq, reason: r.reason })}
      </p>
      <p role="status" data-signatures={s.state} className={SIGNATURE_TONE[s.state]}>
        {t(`audit.sign_${s.state}`, {
          n: s.checkpoints,
          seq: s.first_bad_seq ?? s.signed_through_seq,
          unsigned: s.unsigned_events,
          reason: s.reason ? t(`audit.signReason_${s.reason}`) : '',
        })}
      </p>
    </div>
  )
}

/** Settings: the check with a large answer, and the place where the log was changed. */
export function IntegrityPanel() {
  const { t } = useTranslation()
  const { result, busy, verify } = useVerification()
  const state = !result ? 'unknown' : result.ok && result.signatures.state !== 'invalid' ? 'ok' : 'bad'
  const Icon = { unknown: ShieldQuestion, ok: CircleCheck, bad: CircleX }[state]
  const tone = {
    unknown: 'border-border bg-surface-2 text-muted',
    ok: 'border-allow-border bg-allow-bg text-allow-fg',
    bad: 'border-block-border bg-block-bg text-block-fg',
  }[state]
  const bad = result ? (result.first_bad_seq ?? result.signatures.first_bad_seq) : null
  return (
    <div className="card space-y-4 p-5">
      <p className="text-sm text-muted">{t('settings.integrityIntro')}</p>
      <div data-integrity={state} className={`flex flex-wrap items-center gap-4 rounded-lg border p-4 ${tone}`}>
        <Icon key={state} aria-hidden size={40} className={state === 'unknown' ? '' : 'badge-pop'} />
        <span className="text-base font-semibold">{t(`settings.integrity_${state}`)}</span>
        <Button variant="primary" loading={busy} onClick={() => void verify()} className="ml-auto">
          {!busy && <ShieldCheck aria-hidden size={14} />}
          {t('audit.verify')}
        </Button>
      </div>
      {result && <VerificationText result={result} />}
      {result && bad !== null && <Around key={bad} seq={bad} />}
    </div>
  )
}

/** The events next to the one that does not match. */
function Around({ seq }: { seq: number }) {
  const { t, i18n } = useTranslation()
  const [events, setEvents] = useState<AuditEvent[] | null>(null)
  const [open, setOpen] = useState<AuditEvent | null>(null)
  if (events === null)
    return (
      <Button
        size="sm"
        onClick={() =>
          void api
            .auditEvents({ before_seq: seq + AROUND + 1, limit: 2 * AROUND + 1 })
            .then(setEvents, () => setEvents([]))
        }
      >
        {t('settings.integrityShow', { seq })}
      </Button>
    )
  if (!events.some((e) => e.seq === seq)) return <p className="text-xs text-danger">{t('settings.integrityGone', { seq })}</p>
  return (
    <>
      <ol className="space-y-1 text-xs">
        {events.toReversed().map((e) => (
          <li key={e.seq}>
            <button
              type="button"
              onClick={() => setOpen(e)}
              data-bad={e.seq === seq || undefined}
              className={`ui-interactive flex w-full items-center gap-3 rounded-md border px-3 py-2 text-left ${
                e.seq === seq ? 'border-block-border bg-block-bg font-semibold text-block-fg' : 'border-border hover:bg-surface-2'
              }`}
            >
              {e.seq === seq && <CircleX aria-label={t('settings.integrityHere')} size={14} />}
              <span className="tabular-nums">#{e.seq}</span>
              <span>{new Date(e.ts_utc).toLocaleString(i18n.language)}</span>
              <code>{`${e.stage} · ${e.type}`}</code>
            </button>
          </li>
        ))}
      </ol>
      <EventDrawer event={open} onClose={() => setOpen(null)} />
    </>
  )
}
