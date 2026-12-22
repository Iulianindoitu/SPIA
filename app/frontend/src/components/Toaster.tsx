import { CircleAlert, CircleCheck, Info, ShieldAlert, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { TOAST_DISMISS, TOAST_EVENT, type ToastMessage, type ToastTone } from '../lib/toast'

const ICON: Record<ToastTone, typeof Info> = {
  ok: CircleCheck,
  warn: CircleAlert,
  danger: ShieldAlert,
  info: Info,
}
const TONE: Record<ToastTone, string> = {
  ok: 'text-ok',
  warn: 'text-warn',
  danger: 'text-danger',
  info: 'text-accent',
}
const BAR: Record<ToastTone, string> = {
  ok: 'bg-ok',
  warn: 'bg-warn',
  danger: 'bg-danger',
  info: 'bg-accent',
}

const MAX_SHOWN = 4

/** Adds a notification; when there are too many, the oldest that is not critical goes first. */
function add(prev: ToastMessage[], msg: ToastMessage): ToastMessage[] {
  const items = [...prev.filter((m) => !msg.key || m.key !== msg.key), msg]
  if (items.length <= MAX_SHOWN) return items
  const oldest = items.findIndex((m) => !m.sticky)
  return oldest < 0 ? items : items.filter((_, i) => i !== oldest)
}

/** Top-right notifications, under the header and the protection banner, so they
 *  never cover them or the message box. Each one
 *  disappears by itself (a bar shows the time left), except the critical ones. */
export function Toaster() {
  const { t } = useTranslation()
  const [items, setItems] = useState<ToastMessage[]>([])

  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>()
    const onToast = (e: Event) => {
      const msg = (e as CustomEvent<ToastMessage>).detail
      setItems((prev) => add(prev, msg))
      if (msg.sticky) return
      const timer = setTimeout(() => {
        timers.delete(timer)
        setItems((prev) => prev.filter((m) => m.id !== msg.id))
      }, msg.ms)
      timers.add(timer)
    }
    const onDismiss = (e: Event) =>
      setItems((prev) => prev.filter((m) => m.key !== (e as CustomEvent<string>).detail))
    window.addEventListener(TOAST_EVENT, onToast)
    window.addEventListener(TOAST_DISMISS, onDismiss)
    return () => {
      window.removeEventListener(TOAST_DISMISS, onDismiss)
      window.removeEventListener(TOAST_EVENT, onToast)
      timers.forEach(clearTimeout)
    }
  }, [])

  return (
    <div
      aria-live="polite"
      className="pointer-events-none absolute top-28 right-4 z-[60] flex max-h-[calc(100%-13rem)] w-80 flex-col gap-2 overflow-y-auto"
    >
      {items.map((m) => {
        const Icon = ICON[m.tone]
        return (
          <div
            key={m.id}
            role="status"
            className="toast pointer-events-auto shrink-0 overflow-hidden rounded-lg border border-border bg-surface text-sm"
          >
            <div className="flex items-start gap-2 px-3 py-2.5">
              <Icon aria-hidden size={16} className={`mt-0.5 shrink-0 ${TONE[m.tone]}`} />
              <span className="min-w-0 flex-1">
                {m.text}
                {m.action && (
                  <a
                    href={m.action.href}
                    onClick={() => setItems((prev) => prev.filter((x) => x.id !== m.id))}
                    className="mt-1.5 block w-fit rounded-md border border-border px-2.5 py-1 text-xs font-medium hover:bg-surface-2"
                  >
                    {m.action.label}
                  </a>
                )}
              </span>
              <button
                type="button"
                aria-label={t('toast.close')}
                onClick={() => setItems((prev) => prev.filter((x) => x.id !== m.id))}
                className="rounded p-0.5 text-muted hover:text-text"
              >
                <X aria-hidden size={14} />
              </button>
            </div>
            {!m.sticky && (
              <div
                className={`toast-bar h-0.5 ${BAR[m.tone]}`}
                style={{ animationDuration: `${m.ms}ms` }}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}
