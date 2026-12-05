import { useTranslation } from 'react-i18next'

import { LANGUAGES, type Language, setLanguage } from '../i18n'

/** Stage 1 contains only the interface language; audit log settings follow in stage 9. */
export function SettingsScreen() {
  const { t, i18n } = useTranslation()
  return (
    <section className="mx-auto max-w-5xl space-y-6 p-8">
      <h1 className="text-2xl font-semibold">{t('nav.settings')}</h1>
      <div className="rounded-lg border border-border bg-surface p-5">
        <label className="flex items-center gap-4 text-sm">
          <span className="font-medium">{t('language.label')}</span>
          <select
            value={i18n.language}
            onChange={(e) => setLanguage(e.target.value as Language)}
            className="rounded-md border border-border bg-surface px-2 py-1"
          >
            {LANGUAGES.map((lng) => (
              <option key={lng} value={lng}>
                {t(`language.${lng}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
    </section>
  )
}
