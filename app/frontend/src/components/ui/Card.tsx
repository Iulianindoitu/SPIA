import type { ReactNode } from 'react'

interface Props {
  header?: ReactNode
  footer?: ReactNode
  /** Lifts on hover: only for cards that can be clicked. */
  interactive?: boolean
  className?: string
  children?: ReactNode
}

export function Card({ header, footer, interactive = false, className = '', children }: Props) {
  return (
    <div className={`card ${interactive ? 'card-hover' : ''} ${className}`}>
      {header && <div className="border-b border-border px-5 py-3 font-semibold">{header}</div>}
      <div className="p-5">{children}</div>
      {footer && <div className="border-t border-border px-5 py-3">{footer}</div>}
    </div>
  )
}
