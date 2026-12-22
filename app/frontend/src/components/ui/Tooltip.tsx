import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

const DELAY_MS = 300
const GAP = 6
const MARGIN = 8

/** Short explanation on hover or keyboard focus. Above the element, or below when there is no
 *  room, and always inside the window. It only adds to the element's own label. */
export function Tooltip({ text, children }: { text: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLSpanElement>(null)
  const tip = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const id = useId()

  const show = () => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setOpen(true), DELAY_MS)
  }
  const hide = () => {
    clearTimeout(timer.current)
    setOpen(false)
  }
  useEffect(() => () => clearTimeout(timer.current), [])

  useLayoutEffect(() => {
    if (!open || !anchor.current || !tip.current) return
    const a = anchor.current.getBoundingClientRect()
    const own = tip.current.getBoundingClientRect()
    const above = a.top - own.height - GAP
    const centred = a.left + (a.width - own.width) / 2
    tip.current.style.top = `${above >= MARGIN ? above : a.bottom + GAP}px`
    tip.current.style.left = `${Math.max(MARGIN, Math.min(centred, window.innerWidth - own.width - MARGIN))}px`
  }, [open, text])

  return (
    <span
      ref={anchor}
      className="inline-flex max-w-full"
      aria-describedby={open ? id : undefined}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      onKeyDown={(e) => e.key === 'Escape' && hide()}
    >
      {children}
      {open &&
        createPortal(
          <div
            ref={tip}
            id={id}
            role="tooltip"
            className="ui-tooltip pointer-events-none w-max max-w-72 rounded-md bg-text px-2.5 py-1.5 text-xs text-bg"
          >
            {text}
          </div>,
          document.body,
        )}
    </span>
  )
}
