import type { DashboardData, Verdict } from '../../lib/api'

export const VERDICTS: readonly Verdict[] = ['ALLOW', 'WARN', 'REVIEW', 'BLOCK', 'ERROR']

export const VERDICT_FILL: Record<Verdict, string> = {
  ALLOW: 'var(--viz-allow)',
  WARN: 'var(--viz-warn)',
  REVIEW: 'var(--viz-review)',
  BLOCK: 'var(--viz-stop)',
  ERROR: 'var(--viz-error)',
}

/** Each stage keeps its colour, whatever other stages are drawn. */
export const LINE_STAGES = ['S0', 'S1', 'S2', 'S3', 'S4', 'S5'].map((id, i) => ({ id, color: `var(--viz-line-${i + 1})` }))

/** The service names a bucket by its UTC hour (YYYY-MM-DDTHH) or day (YYYY-MM-DD). */
export const bucketTime = (start: string, bucket: DashboardData['bucket']): number =>
  Date.parse(bucket === 'hour' ? `${start}:00:00Z` : `${start}T00:00:00Z`)

export const bucketLabel = (at: number, bucket: DashboardData['bucket'], locale: string): string =>
  bucket === 'hour'
    ? new Date(at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
    : new Date(at).toLocaleDateString(locale, { day: '2-digit', month: 'short', timeZone: 'UTC' })
