import { Construction } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { ScreenDef } from './registry'

export function PlaceholderScreen({ screen }: { screen: ScreenDef }) {
  const { t } = useTranslation()
  return (
    <section className="mx-auto flex max-w-5xl flex-col items-center gap-3 p-16 text-center">
      <Construction aria-hidden size={40} className="text-muted" />
      <h1 className="text-xl font-semibold">{t('placeholder.title')}</h1>
      <p className="text-muted">
        {t('placeholder.body', { screen: t(`nav.${screen.id}`), stage: screen.stage })}
      </p>
    </section>
  )
}
