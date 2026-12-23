import type { TFunction } from 'i18next'

import type { AuditFilter } from '../../lib/api'

export const PERIOD_HOURS = { '1h': 1, '24h': 24, '7d': 168, '30d': 720, all: null } as const

export interface Choice {
  period: keyof typeof PERIOD_HOURS | 'custom'
  /** Days (YYYY-MM-DD) in local time, both included; for the custom period. */
  from: string
  to: string
  filter: AuditFilter
}

export const DEFAULT_CHOICE: Choice = { period: '24h', from: '', to: '', filter: {} }

/** What the service is asked for. */
export function toFilter({ period, from, to, filter }: Choice, now = Date.now()): AuditFilter {
  if (period === 'custom')
    return {
      ...filter,
      since: from ? new Date(`${from}T00:00:00`).toISOString() : undefined,
      until: to ? new Date(`${to}T23:59:59.999`).toISOString() : undefined,
    }
  const hours = PERIOD_HOURS[period]
  return { ...filter, since: hours ? new Date(now - hours * 3600_000).toISOString() : undefined }
}

/** The filter in words, for a report. */
export function describe({ period, from, to, filter }: Choice, t: TFunction): string {
  const range = period === 'custom' ? `${from || '…'} – ${to || '…'}` : t(`audit.period_${period}`)
  const { q, ...rest } = filter
  const parts = Object.entries(rest).flatMap(([key, value]) => (value ? [`${t(`audit.${key}`)}: ${value}`] : []))
  return [`${t('audit.period')}: ${range}`, ...parts, ...(q ? [`„${q}”`] : [])].join(' · ')
}
