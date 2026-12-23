import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

const DELAY_MS = 300
const GAP = 6
const MARGIN = 8

/** Short explanation on hover or keyboard focus. Above the element, or below when there is no
 *  room, and always inside the window. It only adds to the element's own label. */
export function Tooltip({
  text,
  side = 'top',
  block = false,
  children,
}: {
  text: ReactNode
  side?: 'top' | 'right'
  /** The element takes the whole width (a bar of a chart). */
  block?: boolean
  children: ReactNode
}) {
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
    const box = tip.current
    const a = anchor.current.getBoundingClientRect()
    const clamp = (at: number, own: number, room: number) => Math.max(MARGIN, Math.min(at, room - own - MARGIN))
    const zoom = box.currentCSSZoom ?? 1 // the rectangles are on the screen, the style is inside the zoom
    const place = () => {
      const own = box.getBoundingClientRect()
      const above = a.top - own.height - GAP
      const top = side === 'right' ? a.top + (a.height - own.height) / 2 : above >= MARGIN ? above : a.bottom + GAP
      const left = side === 'right' ? a.right + GAP : a.left + (a.width - own.width) / 2
      box.style.top = `${clamp(top, own.height, window.innerHeight) / zoom}px`
      box.style.left = `${clamp(left, own.width, window.innerWidth) / zoom}px`
    }
    place()
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(place) // the content may arrive later
    watch.observe(box)
    return () => watch.disconnect()
  }, [open, side])

  return (
    <span
      ref={anchor}
      className={block ? 'block' : 'inline-flex max-w-full'}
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
