import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { ScreenId } from '../screens/registry'

const Block = ({ className }: { className: string }) => <div className={`skeleton ${className}`} />

/** The outline of each screen, while its code is being loaded. */
const OUTLINE: Partial<Record<ScreenId, ReactNode>> = {
  chat: (
    <div className="flex h-full">
      <div className="w-44 shrink-0 space-y-3 border-r border-border bg-surface p-3 min-[1100px]:w-64">
        <Block className="h-9" />
        <Block className="h-6" />
        <Block className="h-6" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-4 p-6">
        <Block className="ml-auto h-10 w-1/2" />
        <Block className="h-24 w-3/4" />
        <Block className="mt-auto h-12" />
      </div>
    </div>
  ),
  flow: (
    <div className="grid gap-6 p-(--space-6) md:grid-cols-[16rem_minmax(0,1fr)]">
      <Block className="h-96" />
      <div className="space-y-3">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <Block key={i} className="h-14" />
        ))}
      </div>
    </div>
  ),
  dashboard: (
    <div className="space-y-4 p-(--space-6)">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Block key={i} className="h-24" />
        ))}
      </div>
      <Block className="h-72" />
    </div>
  ),
  audit: (
    <div className="space-y-2 p-(--space-6)">
      <Block className="mb-4 h-10" />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <Block key={i} className="h-9" />
      ))}
    </div>
  ),
  settings: (
    <div className="grid gap-6 p-(--space-6) md:grid-cols-[11rem_minmax(0,1fr)]">
      <Block className="h-64" />
      <Block className="h-80" />
    </div>
  ),
}
const CARDS = (
  <div className="space-y-6 p-(--space-6)">
    <Block className="h-40" />
    <Block className="h-56" />
  </div>
)

export function ScreenSkeleton({ screen }: { screen: ScreenId }) {
  const { t } = useTranslation()
  return (
    <div role="status" aria-label={t('ui.loading')} className="mx-auto h-full max-w-(--content-width)">
      {OUTLINE[screen] ?? CARDS}
    </div>
  )
}
