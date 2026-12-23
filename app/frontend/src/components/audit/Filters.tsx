import { Search, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { api, type AuditFilter } from '../../lib/api'
import { Button } from '../ui/Button'
import { DEFAULT_CHOICE, type Choice, PERIOD_HOURS } from './filter'

const OPTIONS = {
  verdict: ['ALLOW', 'WARN', 'REVIEW', 'BLOCK', 'ERROR'],
  stage: ['input', 'V', 'S0', 'S1', 'S2', 'S3', 'S4', 'S5', 'TG', 'admin', 'audit'],
  severity: ['high', 'medium', 'low'],
  detector: ['rules', 'classifier', 'obfuscation'],
  source: ['user', 'web', 'document', 'email', 'tool_result', 'tool_description', 'model_output'],
} as const
const CONTROL = 'rounded-md border border-border bg-surface px-2 py-1.5 text-xs'

export function Filters({ value, onChange }: { value: Choice; onChange: (c: Choice) => void }) {
  const { t } = useTranslation()
  const [rules, setRules] = useState<string[]>([])
  useEffect(() => {
    api.auditRules().then(setRules, () => {}) // without them only this filter is missing
  }, [])

  const set = (patch: Partial<Choice>) => onChange({ ...value, ...patch })
  const setFilter = (key: keyof AuditFilter, v: string) => set({ filter: { ...value.filter, [key]: v || undefined } })
  const label = (key: string, v: string) =>
    key === 'severity' ? t(`audit.severity_${v}`)
    : key === 'detector' ? t(`detector.${v}`, v)
    : key === 'source' ? t(`lab.source_${v}`, v)
    : v
  const select = (key: 'verdict' | 'stage' | 'severity' | 'detector' | 'source' | 'rule', options: readonly string[]) => (
    <select key={key} value={value.filter[key] ?? ''} onChange={(e) => setFilter(key, e.target.value)} aria-label={t(`audit.${key}`)} className={`${CONTROL} max-w-44`}>
      <option value="">{t(`audit.any_${key}`)}</option>
      {options.map((v) => (
        <option key={v} value={v}>
          {label(key, v)}
        </option>
      ))}
    </select>
  )
  const changed = JSON.stringify(value) !== JSON.stringify(DEFAULT_CHOICE)
  return (
    <div className="flex flex-wrap items-center gap-2">
      <SearchBox value={value.filter.q ?? ''} onChange={(q) => setFilter('q', q)} />
      <select value={value.period} onChange={(e) => set({ period: e.target.value as Choice['period'] })} aria-label={t('audit.period')} className={CONTROL}>
        {[...Object.keys(PERIOD_HOURS), 'custom'].map((p) => (
          <option key={p} value={p}>
            {t(`audit.period_${p}`)}
          </option>
        ))}
      </select>
      {value.period === 'custom' && (
        <>
          <input type="date" value={value.from} max={value.to || undefined} onChange={(e) => set({ from: e.target.value })} aria-label={t('audit.from')} className={CONTROL} />
          <span aria-hidden>–</span>
          <input type="date" value={value.to} min={value.from || undefined} onChange={(e) => set({ to: e.target.value })} aria-label={t('audit.to')} className={CONTROL} />
        </>
      )}
      {select('verdict', OPTIONS.verdict)}
      {select('stage', OPTIONS.stage)}
      {select('severity', OPTIONS.severity)}
      {select('rule', rules)}
      {select('detector', OPTIONS.detector)}
      {select('source', OPTIONS.source)}
      {changed && (
        <Button size="sm" variant="ghost" onClick={() => onChange(DEFAULT_CHOICE)}>
          <X aria-hidden size={12} />
          {t('audit.clearFilters')}
        </Button>
      )}
    </div>
  )
}

/** Searches 300 ms after the last key, not at every letter. */
function SearchBox({ value, onChange }: { value: string; onChange: (q: string) => void }) {
  const { t } = useTranslation()
  const [text, setText] = useState(value)
  const [outer, setOuter] = useState(value)
  if (outer !== value) {
    setOuter(value) // cleared from outside
    if (text.trim() !== value) setText(value)
  }
  useEffect(() => {
    if (text.trim() === value) return
    const timer = setTimeout(() => onChange(text.trim()), 300)
    return () => clearTimeout(timer)
  }, [text, value, onChange])
  return (
    <label className={`${CONTROL} flex min-w-52 flex-1 items-center gap-2 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent`}>
      <Search aria-hidden size={14} className="shrink-0 text-muted" />
      <input
        type="search"
        value={text}
        maxLength={200}
        onChange={(e) => setText(e.target.value)}
        placeholder={t('audit.search')}
        aria-label={t('audit.search')}
        className="w-full bg-transparent outline-none!"
      />
    </label>
  )
}
