import { RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { ClassifierPanel } from '../components/ClassifierPanel'
import { ExternalProvidersPanel } from '../components/ExternalProvidersPanel'
import { OllamaCard } from '../components/OllamaCard'
import { Skeleton } from '../components/ui/Skeleton'
import { usePolling } from '../hooks/usePolling'
import { api } from '../lib/api'
import { formatBytes, formatDate } from '../lib/format'

export function ModelsScreen() {
  const { t, i18n } = useTranslation()
  const { data, error, loading, refresh } = usePolling(api.models, 15_000)
  const status = data?.status ?? null

  return (
    <section className="mx-auto max-w-(--content-width) space-y-6 p-(--space-6)">
      <header className="flex justify-end">
        <button
          type="button"
          onClick={refresh}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-md border border-border bg-surface px-3 py-1.5 text-sm hover:bg-surface-2 disabled:opacity-60"
        >
          <RefreshCw aria-hidden size={14} className={loading ? 'animate-spin' : ''} />
          {t('models.refresh')}
        </button>
      </header>

      {error && (
        <p role="alert" className="rounded-md border border-danger px-4 py-3 text-danger">
          {t(`errors.${error.kind}`)}
        </p>
      )}

      <OllamaCard status={status} />

      <div className="card p-5">
        <h2 className="mb-3 font-medium">{t('models.installed')}</h2>
        {!data && !error && <Skeleton className="h-8" count={3} />}
        {status?.state === 'online' && data && data.models.length === 0 && (
          <p className="text-sm text-muted">{t('models.empty')}</p>
        )}
        {data && data.models.length > 0 && (
          <table className="w-full text-left text-sm">
            <thead className="text-muted">
              <tr>
                <th className="py-2 font-medium">{t('models.name')}</th>
                <th className="py-2 font-medium">{t('models.params')}</th>
                <th className="py-2 font-medium">{t('models.quant')}</th>
                <th className="py-2 text-right font-medium">{t('models.size')}</th>
                <th className="py-2 text-right font-medium">{t('models.modified')}</th>
              </tr>
            </thead>
            <tbody>
              {data.models.map((m) => (
                <tr key={m.name} className="border-t border-border">
                  <td className="py-2 font-mono">{m.name}</td>
                  <td className="py-2">{m.parameter_size ?? '—'}</td>
                  <td className="py-2">{m.quantization ?? '—'}</td>
                  <td className="py-2 text-right">{formatBytes(m.size_bytes, i18n.language)}</td>
                  <td className="py-2 text-right">{formatDate(m.modified_at, i18n.language)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <ClassifierPanel />
      <ExternalProvidersPanel />
    </section>
  )
}
