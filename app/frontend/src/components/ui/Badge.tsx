import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

export type BadgeVariant = 'allow' | 'warn' | 'block' | 'review' | 'error'

const VARIANT: Record<BadgeVariant, string> = {
  allow: 'border-allow-border bg-allow-bg text-allow-fg',
  warn: 'border-warn-border bg-warn-bg text-warn-fg',
  block: 'border-block-border bg-block-bg text-block-fg',
  review: 'border-review-border bg-review-bg text-review-fg',
  error: 'border-error-border bg-error-bg text-error-fg',
}

interface Props {
  variant: BadgeVariant
  /** Colour is never the only sign (SRS §2.1.2): give an icon, a text, or both. */
  icon?: LucideIcon
  title?: string
  className?: string
  children: ReactNode
}

export function Badge({ variant, icon: Icon, title, className = '', children }: Props) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${VARIANT[variant]} ${className}`}
    >
      {Icon && <Icon aria-hidden size={12} />}
      {children}
    </span>
  )
}
