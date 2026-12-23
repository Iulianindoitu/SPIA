import { Check } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { ACCENTS, useAccent } from '../hooks/useAccent'

export function AccentPicker() {
  const { t } = useTranslation()
  const [accent, setAccent] = useAccent()
  return (
    <fieldset className="flex flex-wrap items-center gap-2 text-sm">
      <legend className="float-left mr-4 min-w-40 font-medium">{t('accent.label')}</legend>
      {ACCENTS.map((id) => (
        <label
          key={id}
          className="ui-interactive flex cursor-pointer items-center gap-2 rounded-md border border-border px-2.5 py-1.5 has-checked:border-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
        >
          <input
            type="radio"
            name="accent"
            value={id}
            checked={accent === id}
            onChange={() => setAccent(id)}
            className="sr-only"
          />
          {/* data-accent gives the swatch its own preset, whatever the chosen one is */}
          <span data-accent={id} aria-hidden className="grid size-5 place-items-center rounded-full bg-accent text-accent-text">
            {accent === id && <Check size={12} strokeWidth={3} />}
          </span>
          {t(`accent.${id}`)}
        </label>
      ))}
    </fieldset>
  )
}
