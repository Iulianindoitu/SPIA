import { ShieldCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { updatesPref } from '../../hooks/useSwitches'
import { api, type UpdateInfo } from '../../lib/api'
import { Button } from '../ui/Button'
import { Choices } from '../ui/Choices'

const REPO = 'https://github.com/Iulianindoitu/SPIA'

export function AboutTab() {
  const { t } = useTranslation()
  const [version, setVersion] = useState<string | null>(null)
  useEffect(() => {
    api.info().then((i) => setVersion(i.version), () => {})
  }, [])
  return (
    <div className="card space-y-4 p-5">
      <div className="flex items-center gap-3">
        <ShieldCheck aria-hidden size={36} className="text-accent" />
        <div>
          <h2 className="text-lg font-semibold">{t('app.name')}</h2>
          <p className="text-sm text-muted">{t('app.tagline')}</p>
        </div>
      </div>
      <p className="max-w-prose text-sm">{t('settings.aboutText')}</p>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 text-sm">
        <dt className="font-medium">{t('settings.version')}</dt>
        <dd>{version ?? '—'}</dd>
        <dt className="font-medium">{t('settings.repo')}</dt>
        <dd>
          <a href={REPO} target="_blank" rel="noreferrer" className="break-all text-accent underline">
            {REPO.replace('https://', '')}
          </a>
        </dd>
        <dt className="font-medium">{t('settings.license')}</dt>
        <dd>{t('settings.licenseNone')}</dd>
      </dl>
      <Updates />
    </div>
  )
}

/** The check for a new version: by hand, and at start only if switched on. */
function Updates() {
  const { t } = useTranslation()
  const atStart = updatesPref.use()
  const [busy, setBusy] = useState(false)
  const [info, setInfo] = useState<UpdateInfo | null>(null)
  const check = async () => {
    setBusy(true)
    setInfo(await api.checkUpdates().catch((): UpdateInfo => ({ state: 'failed', current: '', latest: null, url: '' })))
    setBusy(false)
  }
  return (
    <div className="space-y-3 border-t border-border pt-4 text-sm">
      <Choices
        label={t('update.atStart')}
        name="updates"
        options={(['on', 'off'] as const).map((id) => ({ id, label: t(`ui.${id}`) }))}
        value={atStart}
        onChange={updatesPref.set}
      />
      <p className="max-w-prose text-xs text-muted">{t('update.privacy')}</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" loading={busy} onClick={() => void check()}>
          {t('update.check')}
        </Button>
        {info && (
          <p role="status" className={info.state === 'failed' ? 'text-warn' : undefined}>
            {t(`update.${info.state}`, { version: info.latest })}{' '}
            {info.state === 'newer' && (
              <a href={info.url} target="_blank" rel="noreferrer" className="text-accent underline">
                {t('update.open')}
              </a>
            )}
          </p>
        )}
      </div>
    </div>
  )
}
