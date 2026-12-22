import { useTranslation } from 'react-i18next'

import { usePolling } from '../hooks/usePolling'
import { api, type ProviderStatus } from '../lib/api'
import { Tooltip } from './ui/Tooltip'

type Shown = ProviderStatus['state'] | 'checking'

// The shape of the dot differs too: full, empty, half. Never colour alone (SRS §2.1.2).
const DOT: Record<Shown, string> = {
  online: 'live-dot',
  unreachable: 'size-2 rounded-full border-2 border-danger',
  error: 'size-2 rounded-full border-2 border-warn',
  checking: 'dot-half size-2 rounded-full border border-muted',
}
const TEXT: Record<Shown, string> = {
  online: 'text-ok',
  unreachable: 'text-danger',
  error: 'text-warn',
  checking: 'text-muted',
}

/** State of Ollama at the bottom of the sidebar; hover or focus shows the model and latency. */
export function ProviderPill({ provider, collapsed }: { provider: ProviderStatus | null; collapsed: boolean }) {
  const { t } = useTranslation()
  const state: Shown = provider?.state ?? 'checking'
  const label = `Ollama: ${t(`provider.pill_${state}`)}`
  return (
    <Tooltip side="right" text={<Details provider={provider} label={label} />}>
      <a
        href="#/models"
        aria-label={label}
        className={`ui-interactive inline-flex items-center gap-2 rounded-full border border-border text-xs font-medium hover:bg-surface-2 ${TEXT[state]} ${
          collapsed ? 'size-9 justify-center' : 'px-3 py-1.5'
        }`}
      >
        <span aria-hidden className={`shrink-0 ${DOT[state]}`} />
        {!collapsed && label}
      </a>
    </Tooltip>
  )
}

/** Exists only while the tooltip is open, so the model is not asked for in the background. */
function Details({ provider, label }: { provider: ProviderStatus | null; label: string }) {
  const { t } = useTranslation()
  const { data } = usePolling(api.resources, 5_000)
  const loaded = data?.loaded_models?.map((m) => m.name).join(', ')
  return (
    <>
      <span className="block font-semibold">{label}</span>
      {data && <span className="block">{loaded ? t('provider.activeModel', { model: loaded }) : t('provider.noModel')}</span>}
      {provider?.latency_ms != null && (
        <span className="block">{t('provider.latency', { ms: Math.round(provider.latency_ms) })}</span>
      )}
    </>
  )
}
