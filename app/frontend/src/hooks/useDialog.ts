import { type RefObject, useEffect, useRef } from 'react'

const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'

// Open dialogs, the newest last: Escape and Tab belong only to the one on top.
const stack: symbol[] = []

/** Behaviour of a modal window: the focus moves in, Tab stays inside, Escape closes the top
 *  one, and the focus goes back to where it was. */
export function useDialog(panel: RefObject<HTMLElement | null>, open: boolean, onClose: () => void): void {
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })

  useEffect(() => {
    if (!open) return
    const me = Symbol('dialog')
    stack.push(me)
    const before = document.activeElement as HTMLElement | null
    const items = () => [...(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])]
    const first = panel.current?.querySelector<HTMLElement>('[data-autofocus]') ?? items()[0]
    ;(first ?? panel.current)?.focus()

    const onKey = (e: KeyboardEvent) => {
      if (stack.at(-1) !== me) return
      if (e.key === 'Escape') {
        e.preventDefault()
        close.current()
      }
      if (e.key !== 'Tab') return
      const all = items()
      const from = all.indexOf(document.activeElement as HTMLElement)
      const leaving = e.shiftKey ? from <= 0 : from === -1 || from === all.length - 1
      if (!leaving) return
      e.preventDefault()
      ;(all.at(e.shiftKey ? -1 : 0) ?? panel.current)?.focus()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      stack.splice(stack.indexOf(me), 1)
      before?.focus()
    }
  }, [open, panel])
}
