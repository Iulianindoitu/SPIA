import { type KeyboardEvent, type ReactNode, useLayoutEffect, useRef } from 'react'

export interface TabItem<T extends string> {
  id: T
  label: ReactNode
}

interface Props<T extends string> {
  /** Prefix of the element ids: links each tab to its <TabPanel>. */
  id: string
  label: string
  items: readonly TabItem<T>[]
  value: T
  onChange: (id: T) => void
  /** A column instead of a row: up and down move between the tabs. In an `@container` that is
   *  too narrow for a column beside the content, the tabs wrap above it. */
  vertical?: boolean
}

/** Tabs with an animated line. Arrows, Home and End move between them (WAI-ARIA pattern). */
export function Tabs<T extends string>({ id, label, items, value, onChange, vertical = false }: Props<T>) {
  const list = useRef<HTMLDivElement>(null)
  const line = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    const place = () => {
      const tab = list.current?.querySelector<HTMLElement>('[aria-selected="true"]')
      if (tab && line.current)
        line.current.style.transform = vertical
          ? `translateY(${tab.offsetTop}px) scaleY(${tab.offsetHeight})`
          : `translateX(${tab.offsetLeft}px) scaleX(${tab.offsetWidth})`
    }
    place()
    if (!list.current || typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(place) // the labels change width with the font and language
    for (const tab of list.current.querySelectorAll('[role="tab"]')) watch.observe(tab)
    return () => watch.disconnect()
  }, [items, value, vertical])

  const onKeyDown = (e: KeyboardEvent) => {
    const at = items.findIndex((i) => i.id === value)
    const [forward, prev] = vertical ? ['ArrowDown', 'ArrowUp'] : ['ArrowRight', 'ArrowLeft']
    const to = { [forward]: at + 1, [prev]: at - 1, Home: 0, End: items.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    const next = items[(to + items.length) % items.length]
    if (!next) return
    onChange(next.id)
    document.getElementById(`${id}-tab-${next.id}`)?.focus()
  }

  return (
    <div
      ref={list}
      role="tablist"
      aria-label={label}
      aria-orientation={vertical ? 'vertical' : undefined}
      onKeyDown={onKeyDown}
      className={`relative flex gap-1 border-border ${vertical ? 'flex-wrap @3xl:flex-col @3xl:border-l' : 'border-b'}`}
    >
      {items.map((item) => {
        const selected = item.id === value
        return (
          <button
            key={item.id}
            id={`${id}-tab-${item.id}`}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={selected ? `${id}-panel-${item.id}` : undefined}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(item.id)}
            className={`ui-interactive px-3 py-2 text-sm font-medium ${vertical ? 'rounded-md text-left aria-selected:bg-accent/10 @3xl:rounded-l-none' : 'rounded-t-md'} ${selected ? 'text-accent' : 'text-muted hover:text-text'}`}
          >
            {item.label}
          </button>
        )
      })}
      <span ref={line} aria-hidden className={vertical ? 'ui-tab-line ui-tab-line-v hidden @3xl:block' : 'ui-tab-line'} />
    </div>
  )
}

export function TabPanel({ id, tab, children }: { id: string; tab: string; children: ReactNode }) {
  return (
    <div id={`${id}-panel-${tab}`} role="tabpanel" aria-labelledby={`${id}-tab-${tab}`} className="min-w-0 animate-fade-in pt-4 @3xl:pt-0">
      {children}
    </div>
  )
}
