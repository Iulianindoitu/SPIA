import { CircleAlert, CircleCheck, Info, ShieldAlert, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { type ToastMessage, toastText, type ToastTone } from '../../lib/toast'
import { IconButton } from './IconButton'

const LOOK: Record<ToastTone, { icon: typeof Info; text: string; bar: string }> = {
  ok: { icon: CircleCheck, text: 'text-ok', bar: 'bg-ok' },
  warn: { icon: CircleAlert, text: 'text-warn', bar: 'bg-warn' },
  danger: { icon: ShieldAlert, text: 'text-danger', bar: 'bg-danger' },
  info: { icon: Info, text: 'text-accent', bar: 'bg-accent' },
}

/** One notification. components/Toaster.tsx decides which are shown and for how long. */
export function Toast({ message: m, onClose }: { message: ToastMessage; onClose: () => void }) {
  const { t } = useTranslation()
  const { icon: Icon, text, bar } = LOOK[m.tone]
  return (
    <div
      role="status"
      className="toast pointer-events-auto shrink-0 overflow-hidden rounded-md border border-border bg-surface text-sm"
    >
      <div className="flex items-start gap-2 px-3 py-2.5">
        <Icon aria-hidden size={16} className={`mt-0.5 shrink-0 ${text}`} />
        <span className="min-w-0 flex-1">
          {toastText(m.text)}
          {m.action && (
            <a
              href={m.action.href}
              onClick={onClose}
              className="mt-1.5 block w-fit rounded-md border border-border px-2.5 py-1 text-xs font-medium hover:bg-surface-2"
            >
              {toastText(m.action.label)}
            </a>
          )}
        </span>
        <IconButton icon={X} label={t('toast.close')} size="sm" onClick={onClose} className="-mt-1 -mr-1.5" />
      </div>
      {!m.sticky && <div className={`toast-bar h-0.5 ${bar}`} style={{ animationDuration: `${m.ms}ms` }} />}
    </div>
  )
}
