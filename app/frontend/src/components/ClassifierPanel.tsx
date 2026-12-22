import { BrainCircuit, CircleCheck, CircleX, Download, LoaderCircle } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { api, type ClassifierStatus, streamClassifierInstall } from '../lib/api'
import { formatBytes } from '../lib/format'
import { refreshProtection } from '../lib/protection'

/** S2 classifier: state, pinned model, and the explicit download (~300 MB, SHA-256 checked). */
export function ClassifierPanel() {
  const { t, i18n } = useTranslation()
  const [status, setStatus] = useState<ClassifierStatus | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(() => {
    api
      .classifier()
      // An older service (or an unexpected answer) has no S2 status: hide the panel.
      .then((s) => setStatus(typeof s?.state === 'string' && typeof s.revision === 'string' ? s : null))
      .catch(() => setStatus(null))
  }, [])
  useEffect(refresh, [refresh])

  async function install() {
    setError(null)
    setProgress({ done: 0, total: status?.size_bytes ?? 1 })
    try {
      await streamClassifierInstall((ev) => {
        if (ev.type === 'progress') setProgress({ done: ev.done, total: ev.total })
        else if (ev.type === 'done') setStatus(ev)
        else if (ev.type === 'error') setError(t([`classifier.error.${ev.key}`, 'errors.generic']))
      })
    } catch {
      setError(t('errors.generic'))
    } finally {
      setProgress(null)
      refresh()
      void refreshProtection()
    }
  }

  if (!status) return null
  const ready = status.state === 'ready'
  const busy = progress !== null || status.state === 'downloading' || status.state === 'loading'
  return (
    <div className="card p-5">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <BrainCircuit aria-hidden size={16} />
        {t('classifier.title')}
      </h2>
      <p className="mt-1 text-sm text-muted">{t('classifier.intro')}</p>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
        <span
          className={`inline-flex items-center gap-1 font-medium ${
            ready ? 'text-ok' : status.state === 'error' ? 'text-danger' : 'text-warn'
          }`}
        >
          {ready ? (
            <CircleCheck aria-hidden size={14} />
          ) : busy ? (
            <LoaderCircle aria-hidden size={14} className="animate-spin" />
          ) : (
            <CircleX aria-hidden size={14} />
          )}
          {t(`classifier.state_${status.state}`)}
        </span>
        <code className="text-xs text-muted">
          {status.repo} @ {status.revision.slice(0, 7)} · {status.license} ·{' '}
          {formatBytes(status.size_bytes, i18n.language)}
        </code>
        {ready && (
          <span className="text-xs text-muted">
            {t('classifier.threads', { n: status.threads })}
          </span>
        )}
      </div>
      {status.error && <p className="mt-2 text-sm text-danger">{status.error}</p>}
      {!ready && status.state !== 'disabled' && (
        <div className="mt-3 flex items-center gap-3">
          <button
            type="button"
            onClick={() => void install()}
            disabled={busy}
            className="btn-shine inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium text-accent-text disabled:opacity-50"
          >
            <Download aria-hidden size={14} />
            {t('classifier.install', { size: formatBytes(status.size_bytes, i18n.language) })}
          </button>
          {progress && (
            <div
              role="progressbar"
              aria-label={t('classifier.progress')}
              aria-valuemin={0}
              aria-valuemax={progress.total}
              aria-valuenow={progress.done}
              className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2"
            >
              <div
                className="progress-sheen h-full rounded-full bg-accent transition-[width] duration-200"
                style={{ width: `${(100 * progress.done) / Math.max(1, progress.total)}%` }}
              />
            </div>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  )
}
