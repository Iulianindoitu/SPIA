import { CircleAlert, CircleCheck, Info, ShieldAlert, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { TOAST_EVENT, type ToastMessage, type ToastTone } from '../lib/toast'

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

/** Bottom-right notifications; each one disappears by itself (a bar shows the time left). */
export function Toaster() {
  const { t } = useTranslation()
  const [items, setItems] = useState<ToastMessage[]>([])

  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>()
    const onToast = (e: Event) => {
      const msg = (e as CustomEvent<ToastMessage>).detail
      setItems((prev) => [...prev.slice(-3), msg])
      const timer = setTimeout(() => {
        timers.delete(timer)
        setItems((prev) => prev.filter((m) => m.id !== msg.id))
      }, msg.ms)
      timers.add(timer)
    }
    window.addEventListener(TOAST_EVENT, onToast)
    return () => {
      window.removeEventListener(TOAST_EVENT, onToast)
      timers.forEach(clearTimeout)
    }
  }, [])

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-80 flex-col gap-2"
    >
      {items.map((m) => {
        const Icon = ICON[m.tone]
        return (
          <div
            key={m.id}
            role="status"
            className="toast pointer-events-auto overflow-hidden rounded-lg border border-border bg-surface text-sm"
          >
            <div className="flex items-start gap-2 px-3 py-2.5">
              <Icon aria-hidden size={16} className={`mt-0.5 shrink-0 ${TONE[m.tone]}`} />
              <span className="flex-1">{m.text}</span>
              <button
                type="button"
                aria-label={t('toast.close')}
                onClick={() => setItems((prev) => prev.filter((x) => x.id !== m.id))}
                className="rounded p-0.5 text-muted hover:text-text"
              >
                <X aria-hidden size={14} />
              </button>
            </div>
            <div
              className={`toast-bar h-0.5 ${BAR[m.tone]}`}
              style={{ animationDuration: `${m.ms}ms` }}
            />
          </div>
        )
      })}
    </div>
  )
}
