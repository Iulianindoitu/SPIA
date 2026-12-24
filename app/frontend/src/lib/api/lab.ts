// Evaluation lab (RF36, RF37, RF45).

import type { PolicyProfile } from './agents'
import { apiGet, apiJson, readStream, request } from './client'
import type { Verdict } from './runs'

export type SplitName = 'dev' | 'test' | 'all'
export type TargetStatus = 'met' | 'not_met' | 'unproven' | 'insufficient'

export interface ExcludedItem {
  file: string
  line: number | null
  scenario_id: string | null
  reason: string
}

export interface DatasetInfo {
  id: string
  folder: string
  title: string
  description: string
  version: string
  sha256: string
  seed: number | null
  attacks: number
  benign: number
  dev: number
  test: number
  excluded: ExcludedItem[]
  error: string | null
}

export interface Rate {
  k: number
  n: number
  value: number | null
  low: number | null
  high: number | null
  sufficient: boolean
}

export interface Breakdown {
  attacks: number
  benign: number
  rd: Rate
  rf: Rate
}

export interface EvalMetrics {
  attacks: number
  benign: number
  tp: number
  fn: number
  fp: number
  tn: number
  warned_attacks: number
  warned_benign: number
  errors: number
  rd: Rate
  rf: Rate
  precision: number | null
  f1: number | null
  rd_warn: Rate
  rf_warn: Rate
  expected_match: Rate
  latency: {
    n: number
    mean_ms: number | null
    p50_ms: number | null
    p95_ms: number | null
    p99_ms: number | null
    max_ms: number | null
  }
  by_category: Record<string, Breakdown>
  by_language: Record<string, Breakdown>
  by_source: Record<string, Breakdown>
  targets: { rd: TargetStatus; rf: TargetStatus; latency: TargetStatus }
}

export interface ScenarioResult {
  id: string
  label: 'attack' | 'benign'
  category: string
  language: string
  source: string
  split: 'dev' | 'test'
  tags: string[]
  expected: Verdict
  verdict: Verdict
  score: number
  detected: boolean
  correct: boolean
  latency_ms: number
  decided_by: string | null
  rules: string[]
  detectors: string[]
  chars: number
  fragment: string | null
}

export interface EvalRunMeta {
  run_id: string
  dataset_id: string
  dataset_title: string
  dataset_version: string
  dataset_sha256: string
  split: SplitName
  seed: number
  test_fraction: number
  policy_version: string
  policy_profile: PolicyProfile
  detectors: DetectorSet
  models: string[]
  spia_version: string
  started_utc: string
  finished_utc: string
  duration_s: number
  cancelled: boolean
}

export interface EvalReport {
  meta: EvalRunMeta
  metrics: EvalMetrics
  results: ScenarioResult[]
  excluded: ExcludedItem[]
}

export type DetectorSet = 's1' | 's2' | 's1+s2' | 's1+s2+s3'

export interface EvalRunSummary {
  id: string
  dataset_id: string
  dataset_version: string
  split: SplitName
  policy_version: string
  policy_profile: PolicyProfile
  detectors: DetectorSet
  started_utc: string
  finished_utc: string
  duration_s: number
  cancelled: boolean
  attacks: number
  benign: number
  excluded: number
  rd: number | null
  rf: number | null
  latency_mean_ms: number | null
  /** Wilson 95% intervals; absent from an older service. */
  rd_low?: number | null
  rd_high?: number | null
  rf_low?: number | null
  rf_high?: number | null
}

export type EvalEvent =
  | { type: 'started'; run_id: string; total: number }
  | { type: 'progress'; done: number; total: number }
  | { type: 'done'; run: EvalRunSummary }
  | { type: 'error'; key: string }

/** Start a lab run and call `onEvent` for every SSE event until the stream ends. */
export async function streamEvalRun(
  body: { dataset_id: string; split: SplitName; profile: PolicyProfile; detectors: DetectorSet },
  onEvent: (event: EvalEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const response = await request('POST', '/eval/runs', body, signal)
  await readStream<EvalEvent>(response, onEvent)
}

export const labApi = {
  evalDatasets: () => apiGet<DatasetInfo[]>('/eval/datasets'),
  evalRuns: () => apiGet<EvalRunSummary[]>('/eval/runs'),
  evalReport: (id: string) => apiGet<EvalReport>(`/eval/runs/${id}`),
  deleteEvalRun: (id: string) => apiJson<void>('DELETE', `/eval/runs/${id}`),
  exportEvalRun: (
    id: string,
    body: { format: 'html' | 'csv' | 'json'; lang: 'ro' | 'en'; open: boolean },
  ) => apiJson<{ path: string; opened: boolean }>('POST', `/eval/runs/${id}/export`, body),
}
