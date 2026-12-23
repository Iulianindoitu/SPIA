import { LoaderCircle } from 'lucide-react'
import { useTranslation } from 'react-i18next'

/** `decorative`: the text next to it already says what is loading. */
export function Spinner({ size = 16, decorative = false }: { size?: number; decorative?: boolean }) {
  const { t } = useTranslation()
  const icon = <LoaderCircle aria-hidden size={size} className="ui-spinner shrink-0" />
  if (decorative) return icon
  return (
    <span role="status" aria-label={t('ui.loading')} className="inline-flex">
      {icon}
    </span>
  )
}
