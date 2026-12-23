import { useEffect, useState } from 'react'

import { TOAST_DISMISS, TOAST_EVENT, type ToastMessage } from '../lib/toast'
import { Toast } from './ui/Toast'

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
      className="pointer-events-none absolute top-28 right-4 z-(--z-toast) flex max-h-[calc(100%-13rem)] w-80 flex-col gap-2 overflow-y-auto"
    >
      {items.map((m) => (
        <Toast key={m.id} message={m} onClose={() => setItems((prev) => prev.filter((x) => x.id !== m.id))} />
      ))}
    </div>
  )
}
