import { ShieldCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { api } from '../../lib/api'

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
    </div>
  )
}
