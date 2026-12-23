import { useVirtualizer } from '@tanstack/react-virtual'
import { memo, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import type { AuditEvent } from '../../lib/api'

const ROW = 36
// In a narrow place (large zoom, Settings) the details stay only in the drawer.
const COLUMNS = 'grid grid-cols-[4rem_minmax(0,2fr)_3rem_minmax(0,1fr)] items-center gap-2 px-3 @2xl:grid-cols-[4.5rem_10.5rem_4rem_9rem_minmax(0,1fr)]'
const DETAILS = 'hidden truncate @2xl:block'

/** The events, newest first. Only the visible rows exist in the page, so thousands scroll
 *  smoothly; the next page is asked for near the end. */
export function EventTable({
  events,
  more,
  onMore,
  onOpen,
}: {
  events: AuditEvent[]
  more: boolean
  onMore: () => void
  onOpen: (e: AuditEvent) => void
}) {
  const { t } = useTranslation()
  const box = useRef<HTMLDivElement>(null)
  // oxlint-disable-next-line react/incompatible-library -- the rows get plain values, never `list` itself
  const list = useVirtualizer({ count: events.length, getScrollElement: () => box.current, estimateSize: () => ROW, overscan: 12 })
  const rows = list.getVirtualItems()
  const last = rows.at(-1)?.index ?? 0
  useEffect(() => {
    if (more && last >= events.length - 30) onMore()
  }, [more, last, events.length, onMore])

  return (
    <div role="table" aria-label={t('audit.title')} aria-rowcount={more ? -1 : events.length + 1} className="@container overflow-hidden rounded-md border border-border text-xs">
      <div role="row" aria-rowindex={1} className={`${COLUMNS} h-8 border-b border-border bg-surface-2 font-medium text-muted`}>
        {['#', t('audit.time'), t('audit.stage'), t('audit.type')].map((name) => (
          <span key={name} role="columnheader" className="truncate">
            {name}
          </span>
        ))}
        <span role="columnheader" className={DETAILS}>
          {t('audit.details')}
        </span>
      </div>
      <div ref={box} role="rowgroup" data-events className="h-[max(18rem,calc(100dvh-25rem))] overflow-y-auto">
        <div role="presentation" className="relative" style={{ height: list.getTotalSize() }}>
          {rows.map((v) => {
            const e = events[v.index]
            return e && <Row key={e.seq} event={e} index={v.index} top={v.start} onOpen={onOpen} />
          })}
        </div>
      </div>
    </div>
  )
}

const Row = memo(function Row({ event: e, index, top, onOpen }: { event: AuditEvent; index: number; top: number; onOpen: (e: AuditEvent) => void }) {
  const { t, i18n } = useTranslation()
  return (
    <div
      role="row"
      aria-rowindex={index + 2}
      className={`${COLUMNS} absolute inset-x-0 border-b border-border hover:bg-surface-2`}
      style={{ height: ROW, transform: `translateY(${top}px)` }}
    >
      <span role="cell">
        {/* The button covers the row, so the whole row can be clicked. */}
        <button
          type="button"
          aria-label={t('audit.openEvent', { seq: e.seq })}
          onClick={() => onOpen(e)}
          className="tabular-nums text-accent -outline-offset-2 after:absolute after:inset-0"
        >
          {e.seq}
        </button>
      </span>
      <span role="cell" className="truncate">
        {new Date(e.ts_utc).toLocaleString(i18n.language)}
      </span>
      <code role="cell">{e.stage}</code>
      <span role="cell" className="truncate">
        {e.type}
      </span>
      <code role="cell" className={`${DETAILS} text-muted`}>
        {JSON.stringify(e.payload)}
      </code>
    </div>
  )
})
