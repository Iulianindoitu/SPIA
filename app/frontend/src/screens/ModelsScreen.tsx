import { RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { ClassifierPanel } from '../components/ClassifierPanel'
import { ExternalProvidersPanel } from '../components/ExternalProvidersPanel'
import { ProviderBadge } from '../components/ProviderBadge'
import { usePolling } from '../hooks/usePolling'
import { api } from '../lib/api'
import { formatBytes, formatDate } from '../lib/format'

const HELP_KEYS: Record<string, string> = {
  'provider.unreachable': 'provider.unreachableHelp',
  'provider.timeout': 'provider.timeoutHelp',
  'provider.bad_response': 'provider.badResponseHelp',
}

export function ModelsScreen() {
  const { t, i18n } = useTranslation()
  const { data, error, loading, refresh } = usePolling(api.models, 15_000)
  const status = data?.status ?? null

  return (
    <section className="mx-auto max-w-5xl space-y-6 p-8">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">{t('models.title')}</h1>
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

      <div className="rounded-lg border border-border bg-surface p-5">
        <h2 className="mb-3 font-medium">{t('models.providers')}</h2>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
          <span className="font-medium">Ollama</span>
          <span className="font-mono text-muted">{status?.url ?? '—'}</span>
          <ProviderBadge state={status?.state ?? null} />
          {status?.version && (
            <span className="text-muted">{t('models.version', { version: status.version })}</span>
          )}
          {status?.latency_ms != null && (
            <span className="text-muted">{t('models.latency', { ms: status.latency_ms })}</span>
          )}
        </div>
        {status?.message_key && HELP_KEYS[status.message_key] && (
          <p className="mt-3 text-sm text-muted">{t(HELP_KEYS[status.message_key] ?? '')}</p>
        )}
      </div>

      <div className="rounded-lg border border-border bg-surface p-5">
        <h2 className="mb-3 font-medium">{t('models.installed')}</h2>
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
