import { useTranslation } from 'react-i18next'

import { SHORTCUTS } from '../lib/shortcuts'

export function ShortcutList() {
  const { t } = useTranslation()
  return (
    <>
      <dl className="divide-y divide-border text-sm">
        {SHORTCUTS.map((s) => (
          <div key={s.text} className="flex items-center justify-between gap-4 py-2">
            <dt>{t(`shortcuts.${s.text}`)}</dt>
            <dd className="flex shrink-0 items-center gap-1">
              {s.keys.split(/(?=[+…])|(?<=[+…])/).map((key, i) =>
                key === '+' || key === '…' ? (
                  <span key={i} className="text-muted">
                    {key}
                  </span>
                ) : (
                  <kbd key={i} className="rounded border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-xs">
                    {key.trim()}
                  </kbd>
                ),
              )}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-muted">{t('shortcuts.hint')}</p>
    </>
  )
}
