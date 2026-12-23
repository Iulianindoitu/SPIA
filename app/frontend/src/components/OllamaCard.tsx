import { useTranslation } from 'react-i18next'

import type { ProviderStatus } from '../lib/api'
import { ProviderBadge } from './ProviderBadge'

const HELP_KEYS: Record<string, string> = {
  'provider.unreachable': 'provider.unreachableHelp',
  'provider.timeout': 'provider.timeoutHelp',
  'provider.bad_response': 'provider.badResponseHelp',
}

/** Address and state of the local Ollama server, with what to do when it does not answer. */
export function OllamaCard({ status }: { status: ProviderStatus | null }) {
  const { t } = useTranslation()
  return (
    <div className="card p-5">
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
  )
}
