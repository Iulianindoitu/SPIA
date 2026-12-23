import { Moon, Sun } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { notificationsPref } from '../../hooks/useSwitches'
import { setTheme, useTheme } from '../../hooks/useTheme'
import { setZoom, useZoom, ZOOMS } from '../../hooks/useZoom'
import { LANGUAGES, type Language, setLanguage } from '../../i18n'
import { api } from '../../lib/api'
import { PRESENT, SHOW_ONBOARDING } from '../../lib/events'
import { toast } from '../../lib/toast'
import { AccentPicker } from '../AccentPicker'
import { ResourcesPanel } from '../ResourcesPanel'
import { Button } from '../ui/Button'
import { Choices } from '../ui/Choices'

export function GeneralTab() {
  const { t, i18n } = useTranslation()
  const theme = useTheme()
  const zoom = useZoom()
  const notifications = notificationsPref.use()
  return (
    <>
      <div className="card space-y-4 p-5">
        <h2 className="text-base font-semibold">{t('settings.appearance')}</h2>
        <Choices
          label={t('language.label')}
          name="language"
          options={LANGUAGES.map((id) => ({ id, label: t(`language.${id}`) }))}
          value={i18n.language as Language}
          onChange={setLanguage}
        />
        <Choices
          label={t('theme.label')}
          name="theme"
          options={[
            { id: 'light', label: <><Sun aria-hidden size={14} />{t('theme.light')}</> },
            { id: 'dark', label: <><Moon aria-hidden size={14} />{t('theme.dark')}</> },
          ]}
          value={theme}
          onChange={setTheme}
        />
        <AccentPicker />
        <Choices label={t('zoom.label')} name="zoom" options={ZOOMS.map((id) => ({ id, label: `${id} %` }))} value={zoom} onChange={setZoom} />
        <Choices
          label={t('notify.label')}
          name="notifications"
          options={(['on', 'off'] as const).map((id) => ({ id, label: t(`ui.${id}`) }))}
          value={notifications}
          onChange={notificationsPref.set}
        />
        <p className="text-xs text-muted">{t('notify.hint')}</p>
      </div>
      <div className="card flex items-center justify-between gap-4 p-5 text-sm">
        <span>
          <span className="font-medium">{t('present.title')}</span>
          <span className="block text-xs text-muted">{t('present.hint')}</span>
        </span>
        <Button size="sm" className="shrink-0" onClick={() => window.dispatchEvent(new Event(PRESENT))}>
          {t('present.start')}
        </Button>
      </div>
      <div className="card flex items-center justify-between gap-4 p-5 text-sm">
        <span>
          <span className="font-medium">{t('onboarding.title')}</span>
          <span className="block text-xs text-muted">{t('onboarding.again')}</span>
        </span>
        <Button size="sm" className="shrink-0" onClick={() => void api.resetOnboarding().then(() => window.dispatchEvent(new Event(SHOW_ONBOARDING)), () => toast(t('errors.network'), 'danger', { key: 'network' }))}>
          {t('onboarding.open')}
        </Button>
      </div>
      <div className="card flex items-center justify-between gap-4 p-5 text-sm">
        <span>
          <span className="font-medium">{t('study.title')}</span>
          <span className="block text-xs text-muted">{t('study.settingsIntro')}</span>
        </span>
        <a href="#/study" className="ui-interactive shrink-0 rounded-md border border-border px-2.5 py-1 text-xs font-medium hover:bg-surface-2">
          {t('study.open')}
        </a>
      </div>
      <ResourcesPanel />
    </>
  )
}
