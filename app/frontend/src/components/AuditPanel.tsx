import { FileDown, ScrollText, ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { api, type AuditEvent, type AuditFilter, type SignatureReport, type Verdict } from '../lib/api'

const PERIOD_HOURS: Record<string, number | null> = { '1h': 1, '24h': 24, '7d': 168, all: null }
const VERDICTS: Verdict[] = ['ALLOW', 'WARN', 'REVIEW', 'BLOCK', 'ERROR']
const DETECTORS = ['rules', 'classifier', 'obfuscation']
const SOURCES = ['user', 'web', 'document', 'email', 'tool_result', 'tool_description', 'model_output']

const SIGNATURE_TONE: Record<SignatureReport['state'], string> = {
  valid: 'text-ok',
  invalid: 'text-danger',
  none: 'text-muted',
  unavailable: 'text-warn',
  unknown_key: 'text-warn',
}

/** The audit log, filtered by period, decision, detector and source (RF24); chain and signature
 *  check (RNF13) and JSON Lines export. */
/** `heading={false}`: the screen around it already has the title. */
export function AuditPanel({ heading = true }: { heading?: boolean }) {
  const { t, i18n } = useTranslation()
  const [period, setPeriod] = useState('24h')
  const [filter, setFilter] = useState<AuditFilter>({})
  const [events, setEvents] = useState<AuditEvent[] | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [signatures, setSignatures] = useState<SignatureReport | null>(null)

  const effective = useCallback((): AuditFilter => {
    const hours = PERIOD_HOURS[period]
    const since = hours ? new Date(Date.now() - hours * 3600_000).toISOString() : undefined
    return { ...filter, since, limit: 300 }
  }, [filter, period])

  useEffect(() => {
    let alive = true
    api
      .auditEvents(effective())
      .then((e) => alive && setEvents(e))
      .catch(() => alive && setEvents([]))
    return () => {
      alive = false
    }
  }, [effective])

  const [store, setStore] = useState<Awaited<ReturnType<typeof api.auditStorage>> | null>(null)
  useEffect(() => {
    api.auditStorage().then(setStore).catch(() => setStore(null))
  }, [events])

  async function retention() {
    const r = await api.applyRetention()
    setMessage({ ok: true, text: t('audit.retained', { n: r.deleted }) })
    setStore(await api.auditStorage())
  }

  const set = (k: keyof AuditFilter, v: string) => setFilter((f) => ({ ...f, [k]: v || undefined }))

  async function verify() {
    const r = await api.verifyAudit()
    setSignatures(r.signatures)
    setMessage(
      r.ok
        ? { ok: true, text: t('audit.chainOk', { n: r.checked }) }
        : { ok: false, text: t('audit.chainBad', { seq: r.first_bad_seq, reason: r.reason }) },
    )
  }

  async function exportJsonl() {
    const r = await api.exportAudit(effective())
    setMessage({ ok: true, text: t('audit.exported', { n: r.count, path: r.path }) })
  }

  const select = 'rounded-md border border-border bg-surface px-2 py-1 text-xs'
  return (
    <div className="card p-5">
      {heading && (
        <h2 className="mb-1 flex items-center gap-2 text-base font-semibold">
          <ScrollText aria-hidden size={16} />
          {t('audit.title')}
        </h2>
      )}
      <p className="text-sm text-muted">{t('audit.intro')}</p>
      {store && (
        <div
          className={`mt-2 flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-xs ${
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
          <button
            type="button"
            onClick={() => void retention()}
            className="ml-auto rounded-md border border-border px-2 py-0.5 hover:bg-surface-2"
          >
            {t('audit.applyRetention')}
          </button>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select value={period} onChange={(e) => setPeriod(e.target.value)} aria-label={t('audit.period')} className={select}>
          {Object.keys(PERIOD_HOURS).map((p) => (
            <option key={p} value={p}>
              {t(`audit.period_${p}`)}
            </option>
          ))}
        </select>
        <select value={filter.verdict ?? ''} onChange={(e) => set('verdict', e.target.value)} aria-label={t('audit.verdict')} className={select}>
          <option value="">{t('audit.anyVerdict')}</option>
          {VERDICTS.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
        <select value={filter.detector ?? ''} onChange={(e) => set('detector', e.target.value)} aria-label={t('audit.detector')} className={select}>
          <option value="">{t('audit.anyDetector')}</option>
          {DETECTORS.map((d) => (
            <option key={d} value={d}>
              {t(`detector.${d}`, d)}
            </option>
          ))}
        </select>
        <select value={filter.source ?? ''} onChange={(e) => set('source', e.target.value)} aria-label={t('audit.source')} className={select}>
          <option value="">{t('audit.anySource')}</option>
          {SOURCES.map((s) => (
            <option key={s} value={s}>
              {t(`lab.source_${s}`, s)}
            </option>
          ))}
        </select>
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={() => void verify()} className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs hover:bg-surface-2">
            <ShieldCheck aria-hidden size={12} />
            {t('audit.verify')}
          </button>
          <button type="button" onClick={() => void exportJsonl()} className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs hover:bg-surface-2">
            <FileDown aria-hidden size={12} />
            {t('audit.export')}
          </button>
        </div>
      </div>
      {message && (
        <p role="status" className={`mt-2 break-all text-xs ${message.ok ? 'text-ok' : 'text-danger'}`}>
          {message.text}
        </p>
      )}
      {signatures && (
        <p role="status" data-signatures={signatures.state} className={`mt-1 text-xs ${SIGNATURE_TONE[signatures.state]}`}>
          {t(`audit.sign_${signatures.state}`, {
            n: signatures.checkpoints,
            seq: signatures.first_bad_seq ?? signatures.signed_through_seq,
            unsigned: signatures.unsigned_events,
            reason: signatures.reason ? t(`audit.signReason_${signatures.reason}`) : '',
          })}
        </p>
      )}
      <div className="mt-3 max-h-96 overflow-auto">
        {events === null ? null : events.length === 0 ? (
          <p className="text-sm text-muted">{t('audit.none')}</p>
        ) : (
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-surface">
              <tr className="text-muted">
                <th className="py-1 text-left font-medium">#</th>
                <th className="text-left font-medium">{t('audit.time')}</th>
                <th className="text-left font-medium">{t('audit.stage')}</th>
                <th className="text-left font-medium">{t('audit.type')}</th>
                <th className="text-left font-medium">{t('audit.details')}</th>
              </tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.seq} className="border-t border-border align-top">
                  <td className="py-1 pr-2 tabular-nums text-muted">{e.seq}</td>
                  <td className="pr-2 whitespace-nowrap">{new Date(e.ts_utc).toLocaleString(i18n.language)}</td>
                  <td className="pr-2 font-mono">{e.stage}</td>
                  <td className="pr-2">{e.type}</td>
                  <td className="w-full max-w-0 truncate font-mono text-muted" title={JSON.stringify(e.payload)}>
                    {JSON.stringify(e.payload)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
