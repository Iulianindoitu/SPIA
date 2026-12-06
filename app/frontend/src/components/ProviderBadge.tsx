import { CircleAlert, CircleCheck, CircleDashed, CircleX } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { ProviderState } from '../lib/api'

const STYLE: Record<ProviderState, { icon: typeof CircleCheck; className: string }> = {
  online: { icon: CircleCheck, className: 'text-ok' },
  unreachable: { icon: CircleX, className: 'text-danger' },
  error: { icon: CircleAlert, className: 'text-warn' },
}

/** Provider state shown with icon + text + colour, never colour alone (SRS §2.1.2). */
export function ProviderBadge({ state }: { state: ProviderState | null }) {
  const { t } = useTranslation()
  if (state === null) {
    return (
      <span className="inline-flex items-center gap-1.5 text-muted">
        <CircleDashed aria-hidden size={14} />
        {t('provider.checking')}
      </span>
    )
  }
  const { icon: Icon, className } = STYLE[state]
  return (
    <span className={`inline-flex items-center gap-1.5 font-medium ${className}`}>
      {state === 'online' && <span aria-hidden className="live-dot mr-0.5" />}
      <Icon aria-hidden size={14} />
      {t(`provider.${state}`)}
    </span>
  )
}
