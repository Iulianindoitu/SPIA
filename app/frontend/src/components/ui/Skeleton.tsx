import { useTranslation } from 'react-i18next'

/** Placeholder of the content being loaded. `className` gives each block its size. */
export function Skeleton({ className = 'h-4', count = 1 }: { className?: string; count?: number }) {
  const { t } = useTranslation()
  return (
    <div role="status" aria-label={t('ui.loading')} className="space-y-2">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={`skeleton ${className}`} />
      ))}
    </div>
  )
}
