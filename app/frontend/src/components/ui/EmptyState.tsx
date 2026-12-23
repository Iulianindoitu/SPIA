import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

interface Props {
  icon: LucideIcon
  title: string
  message?: ReactNode
  /** What to do next: a <Button> or a link. */
  action?: ReactNode
}

export function EmptyState({ icon: Icon, title, message, action }: Props) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
      <span aria-hidden className="grid size-16 place-items-center rounded-full bg-accent/10 text-accent">
        <Icon size={30} strokeWidth={1.5} />
      </span>
      <p className="text-base font-semibold">{title}</p>
      {message && <div className="max-w-md text-sm text-muted">{message}</div>}
      {action}
    </div>
  )
}
