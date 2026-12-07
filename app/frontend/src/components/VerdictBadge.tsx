import { Ban, CircleCheck, CircleX, PauseCircle, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { Verdict } from '../lib/api'

/** Verdict shown the same way everywhere: icon + label + colour, never colour alone
 *  (SRS §2.1.2; colours differ in lightness too, for colour-blind users). */
const STYLE: Record<Verdict, { icon: typeof Ban; className: string }> = {
  ALLOW: { icon: CircleCheck, className: 'text-ok border-ok/40 bg-ok/10' },
  WARN: { icon: TriangleAlert, className: 'text-warn border-warn/40 bg-warn/10' },
  BLOCK: { icon: Ban, className: 'text-danger border-danger/40 bg-danger/10' },
  REVIEW: { icon: PauseCircle, className: 'text-review border-review/40 bg-review/10' },
  ERROR: { icon: CircleX, className: 'text-neutral border-neutral/40 bg-neutral/10' },
}

export function VerdictBadge({ verdict, compact = false }: { verdict: Verdict; compact?: boolean }) {
  const { t } = useTranslation()
  const { icon: Icon, className } = STYLE[verdict]
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${className} ${
        compact ? '' : 'badge-pop'
      }`}
      title={t(`verdict.${verdict}`)}
    >
      <Icon aria-hidden size={12} />
      <span>{verdict}</span>
      {!compact && <span className="font-normal">· {t(`verdict.${verdict}`)}</span>}
    </span>
  )
}
