/** Small notifications ("Saved", "Protection back on"): any component calls `toast()`,
 *  the single <Toaster/> in App shows them. A window event keeps it dependency-free. */
export type ToastTone = 'ok' | 'warn' | 'danger' | 'info'

export interface ToastMessage {
  id: number
  text: string
  tone: ToastTone
  ms: number
}

export const TOAST_EVENT = 'spia:toast'
let next = 1

export function toast(text: string, tone: ToastTone = 'ok', ms = 3500): void {
  const detail: ToastMessage = { id: next++, text, tone, ms }
  window.dispatchEvent(new CustomEvent<ToastMessage>(TOAST_EVENT, { detail }))
}
