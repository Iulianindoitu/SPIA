import { FileDown, RefreshCw, ScrollText, ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import i18n from '../i18n'
import { api, type AuditEvent, type AuditFilter, streamAuditExport } from '../lib/api'
import { toast } from '../lib/toast'
import { EventDrawer } from './audit/EventDrawer'
import { EventTable } from './audit/EventTable'
import { type Choice, DEFAULT_CHOICE, describe, toFilter } from './audit/filter'
import { Filters } from './audit/Filters'
import { VerificationText } from './audit/Integrity'
import { useVerification } from './audit/useVerification'
import { PdfButton } from './PdfButton'
import { Button } from './ui/Button'
import { EmptyState } from './ui/EmptyState'
import { IconButton } from './ui/IconButton'
import { Skeleton } from './ui/Skeleton'

const PAGE = 300

/** The events of a filter, page after page. */
function useEvents(choice: Choice, generation: number) {
  const [state, setState] = useState<{ events: AuditEvent[]; more: boolean } | null>(null)
  const asked = useRef<{ filter: AuditFilter; busy: boolean }>({ filter: {}, busy: false })

  useEffect(() => {
    // The period is fixed when the list is loaded, so the next pages continue the same list.
    const request = { filter: toFilter(choice), busy: true }
    asked.current = request
    const show = (events: AuditEvent[]) => {
      if (asked.current !== request) return
      request.busy = false
      setState({ events, more: events.length === PAGE })
    }
    api.auditEvents({ ...request.filter, limit: PAGE }).then(show, () => {
      show([])
      toast(i18n.t('errors.network'), 'danger', { key: 'network' })
    })
  }, [choice, generation])

  const loadMore = useCallback(() => {
    const request = asked.current
    if (request.busy || !state?.more) return
    request.busy = true
    const page = { ...request.filter, limit: PAGE, before_seq: state.events.at(-1)?.seq }
    api.auditEvents(page).then(
      (next) => {
        if (asked.current !== request) return
        request.busy = false
        setState((s) => s && { events: [...s.events, ...next], more: next.length === PAGE })
      },
      () => {
        // no second try in a loop: the refresh button loads the list again
        if (asked.current === request) setState((s) => s && { ...s, more: false })
      },
    )
  }, [state])
  return { state, loadMore }
}

/** The audit log (RF24): filters, search, chain and signature check (RNF13), JSON Lines export.
 *  `heading={false}`: the screen around it already has the title. */
export function AuditPanel({ heading = true }: { heading?: boolean }) {
  const { t, i18n } = useTranslation()
  const [choice, setChoice] = useState(DEFAULT_CHOICE)
  const [generation, setGeneration] = useState(0)
  const { state, loadMore } = useEvents(choice, generation)
  const [open, setOpen] = useState<AuditEvent | null>(null)
  const verification = useVerification()
  const [exporting, setExporting] = useState<{ done: number; total: number } | null>(null)
  const [exported, setExported] = useState<string | null>(null)

  async function exportJsonl() {
    setExporting({ done: 0, total: 0 })
    setExported(null)
    try {
      const r = await streamAuditExport(toFilter(choice), (done, total) => setExporting({ done, total }))
      setExported(t('audit.exported', { n: r.count, path: r.path }))
      toast(t('toast.exported', { count: r.count }))
    } catch {
      toast(t('audit.exportFailed'), 'danger')
    } finally {
      setExporting(null)
    }
  }

  return (
    <div className="card space-y-3 p-5">
      {heading && (
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <ScrollText aria-hidden size={16} />
          {t('audit.title')}
        </h2>
      )}
      <p className="text-sm text-muted">{t('audit.intro')}</p>
      <Storage key={generation} onChanged={() => setGeneration((g) => g + 1)} />
      <Filters value={choice} onChange={setChoice} />
      <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="text-xs text-muted">
          {state && t(state.more ? 'audit.shownMore' : 'audit.shown', { n: state.events.length.toLocaleString(i18n.language) })}
        </p>
        <IconButton icon={RefreshCw} label={t('audit.refresh')} title={t('audit.refresh')} size="sm" onClick={() => setGeneration((g) => g + 1)} />
        <div className="ml-auto flex items-center gap-2">
          {exporting && exporting.total > 0 && (
            <progress value={exporting.done} max={exporting.total} aria-label={t('audit.export')} className="h-1.5 w-32 accent-(--accent)" />
          )}
          <Button size="sm" loading={verification.busy} onClick={() => void verification.verify()}>
            {!verification.busy && <ShieldCheck aria-hidden size={12} />}
            {t('audit.verify')}
          </Button>
          <Button size="sm" loading={exporting !== null} onClick={() => void exportJsonl()}>
            {!exporting && <FileDown aria-hidden size={12} />}
            {t('audit.export')}
          </Button>
          <PdfButton
            kind="audit"
            build={async (r) => {
              const events = await api.auditEvents({ ...toFilter(choice), limit: r.PDF_EVENTS })
              return r.auditReport(events, describe(choice, t), t, i18n.language)
            }}
          />
        </div>
      </div>
      {exported && (
        <p role="status" className="text-xs break-all text-ok">
          {exported}
        </p>
      )}
      {verification.result && <VerificationText result={verification.result} />}
      {state === null ? (
        <Skeleton className="h-9" count={8} />
      ) : state.events.length === 0 ? (
        <EmptyState icon={ScrollText} title={t('audit.none')} />
      ) : (
        <EventTable key={state.events[0]?.seq} events={state.events} more={state.more} onMore={loadMore} onOpen={setOpen} />
      )}
      <EventDrawer event={open} onClose={() => setOpen(null)} />
    </div>
  )
}

/** Size of the log and the retention rule (RF43). */
function Storage({ onChanged }: { onChanged: () => void }) {
  const { t, i18n } = useTranslation()
  const [store, setStore] = useState<Awaited<ReturnType<typeof api.auditStorage>> | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let alive = true
    api.auditStorage().then((s) => alive && setStore(s), () => {})
    return () => {
      alive = false
    }
  }, [])

  async function retention() {
    setBusy(true)
    try {
      const r = await api.applyRetention()
      toast(t('audit.retained', { n: r.deleted }))
      onChanged()
    } catch {
      toast(t('errors.network'), 'danger', { key: 'network' })
      setBusy(false)
    }
  }
  if (!store) return null
  return (
    <div
      className={`flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-xs ${
        store.warn ? 'border-warn/50 bg-warn/10 text-warn' : 'border-border text-muted'
      }`}
    >
      <span>
        {t('audit.storage', {
          n: store.events,
          mb: (store.approx_bytes / 1048576).toLocaleString(i18n.language, { maximumFractionDigits: 1 }),
          days: store.retention_days,
        })}
      </span>
      {store.warn && <strong>{t('audit.storageWarn')}</strong>}
      <Button size="sm" loading={busy} onClick={() => void retention()} className="ml-auto">
        {t('audit.applyRetention')}
      </Button>
    </div>
  )
}
