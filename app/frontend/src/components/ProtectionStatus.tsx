import { ShieldAlert, ShieldCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { usePolling } from '../hooks/usePolling'
import { api } from '../lib/api'

/** Sidebar: is SPIA protecting right now, with which profile, and is S2 loaded? Red while
 *  the demonstration mode has protection OFF. */
export function ProtectionStatus() {
  const { t } = useTranslation()
  const policy = usePolling(api.policies, 10_000).data
  const demo = usePolling(api.demoMode, 5_000).data
  if (!policy) return <div className="skeleton mx-3 mb-3 h-14" />
  const off = demo?.active === true
  return (
    <a
      href="#/policies"
      className={`card-hover mx-3 mb-3 flex items-center gap-3 rounded-lg border px-3 py-2.5 text-xs ${
        off ? 'danger-stripes border-danger/60' : 'border-ok/40 bg-ok/5'
      }`}
    >
      {off ? (
        <ShieldAlert aria-hidden size={22} className="shield-off shrink-0" />
      ) : (
        <ShieldCheck aria-hidden size={22} className="shield-ok shrink-0" />
      )}
      <span className="min-w-0">
        <span className={`block font-semibold ${off ? 'text-danger' : 'text-ok'}`}>
          {off ? t('status.off') : t('status.on')}
        </span>
        <span className="block truncate text-muted">
          {t('status.profile', { profile: t(`lab.profile_${policy.active}`) })}
          {' · '}
          {policy.s2_active ? t('status.s2On') : t('status.s2Off')}
        </span>
      </span>
    </a>
  )
}
