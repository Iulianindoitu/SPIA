import { Ban, CircleCheck, CircleX, PauseCircle, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { Verdict } from '../lib/api'
import { Badge, type BadgeVariant } from './ui/Badge'

/** Verdict shown the same way everywhere: icon + label + colour, never colour alone
 *  (SRS §2.1.2; colours differ in lightness too, for colour-blind users). */
const STYLE: Record<Verdict, { icon: typeof Ban; variant: BadgeVariant }> = {
  ALLOW: { icon: CircleCheck, variant: 'allow' },
  WARN: { icon: TriangleAlert, variant: 'warn' },
  BLOCK: { icon: Ban, variant: 'block' },
  REVIEW: { icon: PauseCircle, variant: 'review' },
  ERROR: { icon: CircleX, variant: 'error' },
}

export function VerdictBadge({ verdict, compact = false }: { verdict: Verdict; compact?: boolean }) {
  const { t } = useTranslation()
  const { icon, variant } = STYLE[verdict]
  return (
    <Badge variant={variant} icon={icon} title={t(`verdict.${verdict}`)} className={compact ? '' : 'badge-pop'}>
      <span>{verdict}</span>
      {!compact && <span className="font-normal">· {t(`verdict.${verdict}`)}</span>}
    </Badge>
  )
}
