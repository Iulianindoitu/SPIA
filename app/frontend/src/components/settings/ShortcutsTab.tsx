import { useTranslation } from 'react-i18next'

import { ShortcutList } from '../ShortcutList'

export function ShortcutsTab() {
  const { t } = useTranslation()
  return (
    <div className="card p-5">
      <h2 className="mb-2 text-base font-semibold">{t('shortcuts.title')}</h2>
      <ShortcutList />
    </div>
  )
}
