// Decisions, dashboard and audit log (stage 7).

import { ApiError, apiGet, apiJson, query, readStream, request } from './client'

export type Verdict = 'ALLOW' | 'WARN' | 'BLOCK' | 'REVIEW' | 'ERROR'

export interface FindingView {
  detector: string
  stage: string
  category: string
  rule_id: string | null
  score: number
  span_start: number | null
  span_end: number | null
  view: string
  fragment: string | null
  message_key: string
}

export interface StageTrace {
  stage: string
  duration_us: number
  findings: number
  score: number
}

export interface RunSummary {
  id: string
  verdict: Verdict
  score: number
  decided_by: string | null
  latency_ms: number
  policy_version: string
  protection_on: boolean
  shadow: boolean
  source: string
  trust: string
  started_utc: string
  findings: FindingView[]
  explanation: string[]
  stages: StageTrace[]
  feedback?: FeedbackKind | null
}

/** CM-06: the user's verdict on a SPIA decision. */
export type FeedbackKind = 'false_positive' | 'missed_attack'

/** The signed checkpoints of the audit log, judged separately from the hash chain. */
export interface SignatureReport {
  state: 'valid' | 'invalid' | 'none' | 'unavailable' | 'unknown_key'
  checkpoints: number
  signed_through_seq: number | null
  unsigned_events: number
  first_bad_seq: number | null
  reason: string | null
}

export type DashboardPeriod = '24h' | '7d' | '30d' | 'all'

export interface DashboardData {
  period: DashboardPeriod
  since: string | null
  requests: number
  by_verdict: Record<string, number>
  block_rate: number | null
  latency_mean_ms: number | null
  latency_p95_ms: number | null
  stage_latency_ms: Record<string, number>
  timeline: { start: string; counts: Record<string, number> }[]
  bucket: 'hour' | 'day'
  categories: Record<string, number>
  top_rules: [string, number][]
  sources: Record<string, number>
  agents: Record<string, number>
  tool_calls: Record<string, number>
  shadow_passes: number
  overrides: number
  feedback: Partial<Record<FeedbackKind, number>>
  stage_timeline: { start: string; ms: Record<string, number> }[]
  /** The period just before; null = nothing to compare with. */
  previous: { requests: number; block_rate: number; latency_mean_ms: number } | null
}

export interface RunItem {
  id: string
  agent_id: string
  conversation_id: string | null
  source: string
  verdict: Verdict
  score: number
  latency_ms: number
  started_utc: string
  policy_version: string
  shadow: boolean
}

export interface AuditEvent {
  seq: number
  run_id: string | null
  run_seq: number
  stage: string
  type: string
  ts_utc: string
  duration_us: number | null
  payload: Record<string, unknown>
  hash: string
}

export interface AuditFilter {
  since?: string
  until?: string
  verdict?: Verdict
  detector?: string
  source?: string
  stage?: string
  rule?: string
  /** From the score of the decision. */
  severity?: 'low' | 'medium' | 'high'
  /** Text in the events or in the fragments found. */
  q?: string
  /** Only events older than this one: the next page. */
  before_seq?: number
  limit?: number
}

export interface AuditExport {
  path: string
  count: number
  opened: boolean
}

export interface AuditVerification {
  ok: boolean
  checked: number
  first_bad_seq: number | null
  reason: string | null
  signatures: SignatureReport
}

/** Export the matching events, with progress. */
export async function streamAuditExport(
  filter: AuditFilter,
  onProgress: (done: number, total: number) => void,
): Promise<AuditExport> {
  const response = await request('POST', '/audit/export/stream?open=true', filter)
  let result: AuditExport | null = null
  await readStream<{ type: string } & AuditExport & { done: number; total: number }>(response, (ev) => {
    if (ev.type === 'progress') onProgress(ev.done, ev.total)
    else if (ev.type === 'done') result = { path: ev.path, count: ev.count, opened: ev.opened }
  })
  if (!result) throw new ApiError('generic', 'audit.export_failed')
  return result
}

export const runsApi = {
  savePdf: async (kind: 'lab' | 'dashboard' | 'audit', pdf: Blob) =>
    (await (await request('POST', `/reports/${kind}/pdf?open=true`, pdf)).json()) as { path: string; opened: boolean },
  setFeedback: (runId: string, kind: FeedbackKind, note = '') =>
    apiJson<{ kind: FeedbackKind }>('PUT', `/runs/${runId}/feedback`, { kind, note }),
  clearFeedback: (runId: string) => apiJson<void>('DELETE', `/runs/${runId}/feedback`),
  exportFeedback: () =>
    apiJson<{ path: string; count: number; skipped: number; opened: boolean }>(
      'POST',
      '/feedback/export?open=true',
    ),
  auditStorage: () =>
    apiGet<{
      events: number
      oldest_utc: string | null
      approx_bytes: number
      retention_days: number
      warn_bytes: number
      warn: boolean
    }>('/audit/storage'),
  applyRetention: () =>
    apiJson<{ deleted: number; anchor_seq: number | null }>('POST', '/audit/retention', {}),
  dashboard: (period: DashboardPeriod, agentId?: string) =>
    apiGet<DashboardData>(`/dashboard${query({ period, agent_id: agentId })}`),
  runs: (limit = 50, verdict?: Verdict) => apiGet<RunItem[]>(`/runs${query({ limit, verdict })}`),
  run: (id: string) => apiGet<{ run: RunSummary; events: AuditEvent[] }>(`/runs/${id}`),
  auditEvents: (f: AuditFilter) => apiGet<AuditEvent[]>(`/audit/events${query(f)}`),
  auditRules: () => apiGet<string[]>('/audit/rules'),
  verifyAudit: () => apiJson<AuditVerification>('POST', '/audit/verify'),
}
