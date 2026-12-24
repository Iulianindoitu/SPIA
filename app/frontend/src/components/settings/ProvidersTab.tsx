import { useTranslation } from 'react-i18next'

import { usePolling } from '../../hooks/usePolling'
import { api } from '../../lib/api'
import { ExternalProvidersPanel } from '../ExternalProvidersPanel'
import { OllamaCard } from '../OllamaCard'

export function ProvidersTab() {
  const { t } = useTranslation()
  const { data } = usePolling(api.providers, 15_000, 'providers')
  return (
    <>
      <OllamaCard status={data?.find((p) => p.provider === 'ollama') ?? null} />
      <ExternalProvidersPanel />
      <a href="#/models" className="inline-block text-sm font-medium text-accent underline">
        {t('settings.modelsLink')}
      </a>
    </>
  )
}
