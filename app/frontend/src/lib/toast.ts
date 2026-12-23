/** Small notifications ("Saved", "Protection back on"): any component calls `toast()`,
 *  the single <Toaster/> in App shows them. A window event keeps it dependency-free. */
export type ToastTone = 'ok' | 'warn' | 'danger' | 'info'

/** What a notification says. One that can stay for a long time gives a function, so it follows a
 *  change of language while it is on the screen. */
export type ToastText = string | (() => string)

export const toastText = (text: ToastText): string => (typeof text === 'function' ? text() : text)

export interface ToastOptions {
  ms?: number
  /** Stays until closed. Critical (danger) notifications always do. */
  sticky?: boolean
  /** A newer notification with the same key replaces the older one. */
  key?: string
  /** A button that opens a screen, e.g. `{ label: 'Deschide', href: '#/approvals' }`. */
  action?: { label: ToastText; href: string }
}

export interface ToastMessage {
  id: number
  text: ToastText
  tone: ToastTone
  ms: number
  sticky: boolean
  key?: string
  action?: ToastOptions['action']
}

export const TOAST_EVENT = 'spia:toast'
export const TOAST_DISMISS = 'spia:toast-dismiss'
let next = 1

export function toast(text: ToastText, tone: ToastTone = 'ok', options: ToastOptions = {}): void {
  const { ms = 4000, sticky = tone === 'danger', key, action } = options
  const detail: ToastMessage = { id: next++, text, tone, ms, sticky: sticky || tone === 'danger', key, action }
  window.dispatchEvent(new CustomEvent<ToastMessage>(TOAST_EVENT, { detail }))
}

/** Remove the notification with this key, e.g. when what it announced is over. */
export function dismissToast(key: string): void {
  window.dispatchEvent(new CustomEvent<string>(TOAST_DISMISS, { detail: key }))
}
