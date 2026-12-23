import { X } from 'lucide-react'
import { type ReactNode, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'

import { useDialog } from '../../hooks/useDialog'
import { IconButton } from './IconButton'

export interface OverlayProps {
  open: boolean
  onClose: () => void
  title: ReactNode
  footer?: ReactNode
  children: ReactNode
}

/** Shared by Modal and Drawer: the dimmed page, the title with a close button, the focus. */
export function Overlay({ open, onClose, title, footer, children, place, panel }: OverlayProps & { place: string; panel: string }) {
  const { t } = useTranslation()
  const ref = useRef<HTMLDivElement>(null)
  const titleId = useId()
  useDialog(ref, open, onClose)
  if (!open) return null
  return createPortal(
    <div
      className={`ui-overlay flex ${place}`}
      // mousedown, not click: selecting text and releasing outside must not close it
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`flex flex-col border-border bg-surface text-sm text-text shadow-[var(--shadow-lg)] ${panel}`}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
          <h2 id={titleId} className="min-w-0 text-base font-semibold [overflow-wrap:anywhere]">
            {title}
          </h2>
          <IconButton icon={X} label={t('ui.close')} size="sm" onClick={onClose} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-border px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}
