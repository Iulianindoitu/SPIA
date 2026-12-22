import { FlaskConical, ShieldOff } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { usePolling } from '../hooks/usePolling'
import { api, ApiError, type DemoStatus } from '../lib/api'
import { refreshProtection } from '../lib/protection'
import { toast } from '../lib/toast'

const DURATIONS = [5, 15, 30, 60]

function untilText(status: DemoStatus, locale: string): string {
  return status.until_utc
    ? new Date(status.until_utc).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
    : ''
}

/**
 * Demonstration mode (lab requirement): protection OFF for agents, so the same attack can be
 * shown with and without SPIA. SPIA still analyses and logs what it WOULD have decided. Only
 * simulated tools are affected; it ends by itself and at every restart.
 */
export function DemoModePanel() {
  const { t, i18n } = useTranslation()
  const { data: status, refresh } = usePolling(api.demoMode, 5_000)
  const [minutes, setMinutes] = useState(15)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!status || !status.allowed) return null

  const change = async (active: boolean) => {
    setBusy(true)
    setError(null)
    try {
      await api.setDemoMode(active, minutes, reason.trim())
      if (!active) setReason('')
      toast(t(active ? 'toast.demoOn' : 'toast.demoOff'), active ? 'danger' : 'ok', { ms: 5000, key: 'demo' })
      void refreshProtection()
      refresh()
    } catch (err) {
      setError(err instanceof ApiError && err.kind === 'generic' ? `demo.error.${err.message.replace('demo.', '')}` : 'errors.generic')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className={`card p-5 ${status.active ? 'danger-stripes border-danger/60' : ''}`}
    >
      <h2 className="mb-2 flex items-center gap-2 text-base font-semibold">
        <FlaskConical aria-hidden size={18} />
        {t('demo.title')}
      </h2>
      <p className="text-sm text-muted">{t('demo.intro')}</p>
      <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-muted">
        <li>{t('demo.rule1')}</li>
        <li>{t('demo.rule2')}</li>
        <li>{t('demo.rule3')}</li>
      </ul>

      {status.active ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p role="status" className="flex items-center gap-2 text-sm font-semibold text-danger">
            <ShieldOff aria-hidden size={16} />
            {t('demo.on', { until: untilText(status, i18n.language) })}
          </p>
          <span className="text-xs text-muted">{t('demo.reasonShown', { reason: status.reason })}</span>
          <button
            type="button"
            onClick={() => void change(false)}
            disabled={busy}
            className="ml-auto rounded-md bg-ok px-3 py-1.5 text-sm font-medium text-white disabled:opacity-60"
          >
            {t('demo.stop')}
          </button>
        </div>
      ) : (
        <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
          <label className="text-xs">
            <span className="font-medium">{t('demo.reason')}</span>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={300}
              placeholder={t('demo.reasonPlaceholder')}
              className="mt-1 w-full rounded-md border border-border bg-surface px-2 py-1 text-sm"
            />
          </label>
          <label className="text-xs">
            <span className="font-medium">{t('demo.duration')}</span>
            <select
              value={minutes}
              onChange={(e) => setMinutes(Number(e.target.value))}
              className="mt-1 block rounded-md border border-border bg-surface px-2 py-1 text-sm"
            >
              {DURATIONS.map((m) => (
                <option key={m} value={m}>
                  {t('demo.minutes', { count: m })}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => void change(true)}
            disabled={busy || reason.trim().length < 10}
            className="rounded-md bg-danger px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
          >
            {t('demo.start')}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-xs text-danger">
          {t(error, { defaultValue: t('errors.generic') })}
        </p>
      )}
    </div>
  )
}

/** Shown on every screen while the demonstration mode is on, so nobody forgets it. */
export function DemoModeBanner() {
  const { t, i18n } = useTranslation()
  const { data: status } = usePolling(api.demoMode, 5_000)
  if (!status?.active) return null
  return (
    <p
      role="status"
      className="danger-stripes flex shrink-0 items-center gap-2 border-b border-danger/50 px-6 py-1.5 text-xs font-semibold text-danger"
    >
      <ShieldOff aria-hidden size={12} />
      {t('demo.banner', { until: untilText(status, i18n.language) })}
      <a href="#/policies" className="ml-auto underline">
        {t('demo.manage')}
      </a>
    </p>
  )
}
