import { RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { usePolling } from '../../hooks/usePolling'
import { ApiError, api, type PolicyProfile } from '../../lib/api'
import { toast } from '../../lib/toast'
import { Button } from '../ui/Button'
import { Choices } from '../ui/Choices'
import { Skeleton } from '../ui/Skeleton'

/** The active profile and the folder of the files; everything else is on the Policies screen. */
export function PoliciesTab() {
  const { t } = useTranslation()
  const { data: p, refresh } = usePolling(api.policies, 10_000)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  /** Activating a profile reads its files again, so it is also the reload. */
  async function activate(profile: PolicyProfile, message: string) {
    setBusy(true)
    setError(null)
    try {
      await api.activatePolicy(profile)
      toast(message)
    } catch (err) {
      setError(err instanceof ApiError && err.kind === 'generic' ? t('policies.invalid', { detail: err.message }) : t('errors.network'))
    } finally {
      setBusy(false)
      refresh()
    }
  }

  if (!p)
    return (
      <div className="card p-5">
        <Skeleton className="h-8" count={4} />
      </div>
    )
  return (
    <div className="card space-y-4 p-5">
      <Choices
        label={t('settings.activeProfile')}
        name="profile"
        options={p.profiles.filter((x) => x.ok).map((x) => ({ id: x.name, label: t(`lab.profile_${x.name}`) }))}
        value={p.active}
        onChange={(x) => void activate(x, t('toast.policyActivated', { profile: t(`lab.profile_${x}`) }))}
      />
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 text-sm">
        <dt className="font-medium">{t('settings.policyVersion')}</dt>
        <dd>
          <code>{p.version}</code>
        </dd>
        {p.directory && (
          <>
            <dt className="font-medium">{t('settings.policyFolder')}</dt>
            <dd>
              <code className="[overflow-wrap:anywhere] select-all">{p.directory}</code>
            </dd>
          </>
        )}
      </dl>
      <div className="flex flex-wrap items-center gap-3">
        <Button loading={busy} onClick={() => void activate(p.active, t('toast.policyReloaded'))}>
          {!busy && <RefreshCw aria-hidden size={14} />}
          {t('settings.reload')}
        </Button>
        <span className="text-xs text-muted">{t('settings.reloadHint')}</span>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger [overflow-wrap:anywhere]">
          {error}
        </p>
      )}
      <a href="#/policies" className="inline-block text-sm font-medium text-accent underline">
        {t('settings.openPolicies')}
      </a>
    </div>
  )
}
