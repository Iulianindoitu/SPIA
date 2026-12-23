import { SseParser } from './sse'

// Client for the local SPIA service (/api/v1).
//
// Token handling (ARCHITECTURE §6.4): the desktop shell hands the UI token to the page after
// each load (spia_app/desktop.py, give_token); in development the Vite proxy attaches it, so
// the page never sees it.

export type ProviderState = 'online' | 'unreachable' | 'error'

export interface ProviderStatus {
  provider: string
  url: string
  state: ProviderState
  version: string | null
  message_key: string | null
  latency_ms: number | null
}

export interface ModelInfo {
  name: string
  size_bytes: number
  modified_at: string | null
  family: string | null
  parameter_size: string | null
  quantization: string | null
}

export interface ModelList {
  status: ProviderStatus
  models: ModelInfo[]
}

export class ApiError extends Error {
  readonly kind: 'unauthorized' | 'network' | 'generic'

  constructor(kind: ApiError['kind'], message: string) {
    super(message)
    this.kind = kind
  }
}

const TOKEN_EVENT = 'spia:token'
const TOKEN_TIMEOUT_MS = 10_000
let tokenPromise: Promise<string | null> | null = null

function takeToken(): string | null {
  const holder = window as unknown as { __spiaToken?: string }
  const token = holder.__spiaToken ?? null
  delete holder.__spiaToken
  return token
}

function readShellToken(): Promise<string | null> {
  const ready = takeToken()
  if (ready || import.meta.env.DEV) return Promise.resolve(ready)
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(null), TOKEN_TIMEOUT_MS)
    window.addEventListener(
      TOKEN_EVENT,
      () => {
        window.clearTimeout(timer)
        resolve(takeToken())
      },
      { once: true },
    )
  })
}

function getToken(): Promise<string | null> {
  tokenPromise ??= readShellToken()
  return tokenPromise
}

async function request(method: string, path: string, body?: unknown, signal?: AbortSignal) {
  const token = await getToken()
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = body instanceof Blob ? body.type : 'application/json'
  let response: Response
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      headers,
      body: body === undefined || body instanceof Blob ? body : JSON.stringify(body),
      signal,
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    throw new ApiError('network', 'network error')
  }
  if (response.status === 401) throw new ApiError('unauthorized', 'unauthorized')
  if (!response.ok) {
    let detail = `HTTP ${response.status}`
    try {
      const json = (await response.json()) as { detail?: unknown }
      if (typeof json.detail === 'string') detail = json.detail
    } catch {
      /* body is not JSON */
    }
    throw new ApiError('generic', detail)
  }
  return response
}

export async function apiGet<T>(path: string): Promise<T> {
  return (await (await request('GET', path)).json()) as T
}

async function apiJson<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await request(method, path, body)
  return (response.status === 204 ? undefined : await response.json()) as T
}

// ---- chat (RF25) --------------------------------------------------------------------------

export type MessageStatus = 'complete' | 'streaming' | 'interrupted' | 'error' | 'blocked'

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

export interface Conversation {
  id: string
  title: string
  model: string
  created_utc: string
  updated_utc: string
  message_count: number
}

export interface ChatMessage {
  id: string
  conversation_id: string
  seq: number
  role: 'user' | 'assistant'
  content: string
  status: MessageStatus
  model: string | null
  created_utc: string
  tokens_in: number | null
  tokens_out: number | null
  duration_ms: number | null
  error_key: string | null
  run_id?: string | null
  analysis?: RunSummary | null
  attachments?: Attachment[]
  override?: Override | null
}

/** CM-10: a blocked message the administrator sent anyway (once, bound to its hash). */
export interface Override {
  id: string
  message_id: string
  run_id: string | null
  content_sha256: string
  reason: string
  score: number
  created_utc: string
  expires_utc: string
  used_utc: string | null
}

/** Scores at or above this need the typed confirmation (server: OVERRIDE_CONFIRM_SCORE). */
export const OVERRIDE_CONFIRM_SCORE = 0.9

/** A document attached to a message; its text stays on the server. */
export interface Attachment {
  id: string
  conversation_id: string
  message_id: string | null
  filename: string
  kind: string
  size_bytes: number
  pages: number | null
  chars: number
  truncated: boolean
  long_document: boolean
  has_summary: boolean
  run_id: string | null
  created_utc: string
  analysis: RunSummary | null
}

/** File types the server can read (spia_app/adapters/documents.py), for the file picker. */
export const DOCUMENT_ACCEPT = [
  '.pdf', '.docx', '.docm', '.odt', '.xlsx', '.xlsm', '.ods', '.pptx', '.pptm', '.odp',
  '.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.jsonl', '.xml', '.yaml', '.yml',
  '.html', '.htm', '.xhtml', '.log', '.ini', '.cfg', '.toml', '.rst', '.tex', '.sql', '.srt',
  '.vtt', '.py', '.js', '.ts', '.java', '.c', '.cpp', '.h', '.cs', '.go', '.rs', '.sh',
  '.ps1', '.bat', '.doc', '.xls', '.ppt', '.rtf',
].join(',')

export type ChatEvent =
  | { type: 'user_message'; message: ChatMessage }
  | ({ type: 'analysis' } & RunSummary)
  | { type: 'blocked'; message: ChatMessage | null }
  | { type: 'assistant'; message: ChatMessage }
  | { type: 'token'; delta: string }
  | { type: 'done'; message: ChatMessage }
  | { type: 'error'; key: string; message: ChatMessage | null }
  | { type: 'progress'; key: string; current: number; total: number; name: string }
  | { type: 'overridden'; message: ChatMessage; override: Override }
  | { type: 'retry'; removed: string }

/** POST a message and call `onEvent` for every SSE event until the stream ends. */
export async function streamMessage(
  conversationId: string,
  content: string,
  onEvent: (event: ChatEvent) => void,
  signal: AbortSignal,
  protect = true,
  attachmentIds: string[] = [],
): Promise<void> {
  const response = await request(
    'POST',
    `/chat/conversations/${conversationId}/messages`,
    { content, protect, attachment_ids: attachmentIds },
    signal,
  )
  await readEvents(response, onEvent)
}

/** Ask the model again for the last answer, when it failed or was stopped (stage 13). */
export async function streamRetry(
  conversationId: string,
  onEvent: (event: ChatEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const response = await request('POST', `/chat/conversations/${conversationId}/retry`, undefined, signal)
  await readEvents(response, onEvent)
}

/** Read an SSE response and call `onEvent` for every event until the stream ends. */
async function readEvents(response: Response, onEvent: (event: ChatEvent) => void) {
  if (!response.body) throw new ApiError('generic', 'empty stream')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  const parser = new SseParser()
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    for (const ev of parser.feed(value)) {
      const data = JSON.parse(ev.data) as Record<string, unknown>
      onEvent({ type: ev.event, ...data } as ChatEvent)
    }
  }
}

/** SHA-256 (hex) of a text, to bind an override to what the administrator saw. */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** CM-10: grant an override for a blocked message, then stream the model's answer. */
export async function streamOverride(
  message: ChatMessage,
  reason: string,
  confirm: string,
  onEvent: (event: ChatEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const base = `/chat/conversations/${message.conversation_id}/messages/${message.id}/override`
  const body = { reason, confirm, content_sha256: await sha256Hex(message.content) }
  const granted = (await (await request('POST', base, body, signal)).json()) as Override
  await readEvents(await request('POST', `${base}/${granted.id}/send`, undefined, signal), onEvent)
}

/** The protection in force (spia_app/services/status.py): the worst level that applies, and
 *  everything that applies in `issues`. */
export interface ProtectionStatus {
  level: 'protected' | 'reduced' | 'chat_unprotected' | 'off'
  issues: ProtectionStatus['level'][]
  profile: PolicyProfile
  policy_version: string
  s2_active: boolean
  s2_state: ClassifierStatus['state']
  chat_protected: boolean
  demo_active: boolean
  demo_until_utc: string | null
}

/** The signed checkpoints of the audit log, judged separately from the hash chain. */
export interface SignatureReport {
  state: 'valid' | 'invalid' | 'none' | 'unavailable' | 'unknown_key'
  checkpoints: number
  signed_through_seq: number | null
  unsigned_events: number
  first_bad_seq: number | null
  reason: string | null
}

/** Demonstration mode: protection OFF for agents, simulated tools only. */
export interface DemoStatus {
  allowed: boolean
  active: boolean
  until_utc: string | null
  reason: string | null
  started_utc: string | null
}

// ---- first-run guide (WIREFRAMES §9) -------------------------------------------------------

/** Look of the interface; null = never chosen. */
export interface UiPreferences {
  theme: 'light' | 'dark' | null
  language: 'ro' | 'en' | null
  accent: 'blue' | 'teal' | 'indigo' | null
  sidebar: 'expanded' | 'collapsed' | null
  zoom: '90' | '100' | '110' | '125' | null
  /** Windows notifications (default on) and the version check at start (default off). */
  notifications?: 'on' | 'off' | null
  updates?: 'on' | 'off' | null
}

export interface OnboardingState {
  done: boolean
  chat_model: string
  profile: PolicyProfile
  profiles: PolicyProfile[]
}

export type PullEvent =
  | { type: 'progress'; status: string; completed: number | null; total: number | null }
  | { type: 'done'; model: string }
  | { type: 'error'; key: string; detail: string }

/** Download an Ollama model; `onEvent` gets the progress until `done` or `error`. */
export async function streamPull(
  model: string,
  onEvent: (event: PullEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const response = await request('POST', '/models/pull', { model }, signal)
  if (!response.body) throw new ApiError('generic', 'empty stream')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  const parser = new SseParser()
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    for (const ev of parser.feed(value)) {
      onEvent({ type: ev.event, ...(JSON.parse(ev.data) as object) } as PullEvent)
    }
  }
}

/** Upload one document as the raw body; the server extracts and analyses it right away. */
export async function uploadAttachment(
  conversationId: string,
  file: Blob & { name: string },
  protect: boolean,
): Promise<Attachment> {
  const token = await getToken()
  const headers: Record<string, string> = { 'Content-Type': 'application/octet-stream' }
  if (token) headers.Authorization = `Bearer ${token}`
  const query = new URLSearchParams({ filename: file.name, protect: String(protect) })
  let response: Response
  try {
    response = await fetch(`/api/v1/chat/conversations/${conversationId}/attachments?${query}`, {
      method: 'POST',
      headers,
      body: file,
    })
  } catch {
    throw new ApiError('network', 'network error')
  }
  if (response.status === 401) throw new ApiError('unauthorized', 'unauthorized')
  if (!response.ok) {
    let detail = 'document.failed'
    try {
      const json = (await response.json()) as { detail?: unknown }
      if (typeof json.detail === 'string') detail = json.detail
    } catch {
      /* body is not JSON */
    }
    throw new ApiError('generic', detail)
  }
  return (await response.json()) as Attachment
}

// ---- resources (CPU / RAM / GPU plan) -----------------------------------------------------

export interface LoadedModel {
  name: string
  size_bytes: number
  vram_bytes: number
  context_length: number | null
  expires_at: string | null
}

export interface ResourceReport {
  plan: {
    num_thread: number
    thread_source: 'share' | 'fixed'
    cpu_share: number
    expected_cpu_percent: number
    logical_cpus: number
    physical_cores: number
    placement: 'cpu' | 'gpu' | 'auto'
    keep_alive: string
    num_ctx: number
    doc_budget_chars: number
  }
  usage: {
    cpu_percent: number
    ram_total_bytes: number
    ram_available_bytes: number
    spia_rss_bytes: number
  }
  loaded_models: LoadedModel[]
  measured_utc: number
}

// ---- evaluation lab (RF36, RF37, RF45) ----------------------------------------------------

export type SplitName = 'dev' | 'test' | 'all'
export type PolicyProfile = 'permissive' | 'balanced' | 'strict'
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
  if (!response.body) throw new ApiError('generic', 'empty stream')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  const parser = new SseParser()
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    for (const ev of parser.feed(value)) {
      const data = JSON.parse(ev.data) as Record<string, unknown>
      onEvent({ type: ev.event, ...data } as EvalEvent)
    }
  }
}

// ---- S2 classifier ------------------------------------------------------------------------

export interface ClassifierStatus {
  state: 'disabled' | 'not_installed' | 'downloading' | 'loading' | 'ready' | 'error'
  model: string
  repo: string
  revision: string
  license: string
  size_bytes: number
  threads: number
  load_ms: number | null
  error: string | null
}

export type InstallEvent =
  | { type: 'progress'; done: number; total: number }
  | ({ type: 'done' } & ClassifierStatus)
  | { type: 'error'; key: string; detail?: string | null }

/** Download, verify and load the S2 model, reporting progress. */
export async function streamClassifierInstall(
  onEvent: (event: InstallEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const response = await request('POST', '/classifier/install', undefined, signal)
  if (!response.body) throw new ApiError('generic', 'empty stream')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  const parser = new SseParser()
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    for (const ev of parser.feed(value)) {
      const data = JSON.parse(ev.data) as Record<string, unknown>
      onEvent({ type: ev.event, ...data } as InstallEvent)
    }
  }
}

// ---- agents, approvals, policies (stage 6) --------------------------------------------------

export type CallState = 'allowed' | 'blocked' | 'pending' | 'approved' | 'rejected' | 'expired'

export interface ToolCallView {
  id: string
  agent_id: string
  tool: string
  risk: 'read' | 'write' | 'external' | null
  taint: 'clean' | 'untrusted' | 'suspicious'
  verdict: Verdict
  state: CallState
  allowed: boolean
  args: Record<string, unknown>
  context_ids: string[]
  reasons: string[]
  schema_errors: string[]
  findings: { detector: string; rule_id: string | null; category: string; score: number; fragment: string | null; message_key: string }[]
  policy_version: string
  latency_ms: number
  created_utc: string
  expires_utc: string | null
  decided_utc: string | null
  decided_by: string | null
  comment: string | null
  deceived: boolean
  decoy: string | null
}

/** Where a piece of the agent's context came from, and what SPIA decided about it. */
export interface ContextView {
  id: string
  source: string
  trust: string
  verdict: Verdict
  score: number
  chars: number
  run_id: string | null
  created_utc: string
}

export interface AgentView {
  id: string
  created_utc: string
  last_seen_utc: string
  killed: boolean
  killed_utc: string | null
  kill_reason: string | null
  quarantined: boolean
  calls: number
  blocked: number
  pending: number
}

export interface ArgSpec {
  type: string
  required: boolean
  enum: unknown[] | null
  pattern: string | null
  format: string | null
  max_length: number | null
  minimum: number | null
  maximum: number | null
  items: string | null
  allowed_domains: string[]
}

export interface ToolSpec {
  name: string
  risk: 'read' | 'write' | 'external'
  description: string
  args: Record<string, ArgSpec>
  require_approval: boolean
}

export interface PolicyView {
  active: PolicyProfile
  version: string
  profiles: {
    name: PolicyProfile
    version: string | null
    ok: boolean
    error: string | null
    /** What the profile does; absent from an older service. */
    thresholds?: Record<string, { warn: number; block: number }>
    tool_decisions?: Record<string, Record<string, Verdict>>
    s3?: boolean
  }[]
  thresholds: Record<string, { warn: number; block: number }>
  detector_weights: Record<string, number>
  rules: number
  tools: ToolSpec[]
  tool_decisions: Record<string, Record<string, Verdict>>
  approval_timeout_s: number | null
  s2_active: boolean
  s3_enabled: boolean
  s3_sources?: string[]
  honeypot: boolean
  /** Folder of the policy files; absent from an older service. */
  directory?: string
}

// ---- dashboard, runs, audit log (stage 7) -------------------------------------------------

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
  if (!response.body) throw new ApiError('generic', 'empty stream')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  const parser = new SseParser()
  let result: AuditExport | null = null
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    for (const ev of parser.feed(value)) {
      const data = JSON.parse(ev.data)
      if (ev.event === 'progress') onProgress(data.done, data.total)
      else if (ev.event === 'done') result = data as AuditExport
    }
  }
  if (!result) throw new ApiError('generic', 'audit.export_failed')
  return result
}

function query(params: object): string {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') q.set(k, String(v))
  const text = q.toString()
  return text ? `?${text}` : ''
}

export interface ExternalProvider {
  name: string
  base_url: string
  models: string[]
  has_key: boolean
}

export interface PolicyFileView {
  name: string
  content: string
  sha256: string
}

export interface PolicyValidation {
  ok: boolean
  issues: { file: string | null; line: number | null; message: string }[]
  profiles: Record<string, string>
}

export interface UpdateInfo {
  state: 'newer' | 'current' | 'none' | 'failed'
  current: string
  latest: string | null
  url: string
}

export interface AppInfo {
  name: string
  version: string
  default_chat_model: string
}

/** Stage 13: demonstration attacks aimed at an open conversation, with SPIA's decision. */
export interface InjectSuggestion {
  id: string
  technique: string
  text: string
  targets: string[]
  verdict: Verdict
  score: number
  stages: string[]
}

export interface InjectSuggestions {
  lang: 'ro' | 'en'
  turns: number
  topic: string | null
  kinds: string[]
  documents: string[]
  policy_version: string
  items: InjectSuggestion[]
}

/** User studies (RNF17 SUS, RNF18 integration time), stage 13. */
export interface StudyStats {
  n: number
  mean: number | null
  sd: number | null
  low: number | null
  high: number | null
  max: number | null
  met: boolean
}

export interface StudyResults {
  directory: string
  next_participant: string
  sus: { participant: string; role: string; score: number }[]
  sus_stats: StudyStats
  integration: { participant: string; start: string; first_call: string; minutes: number }[]
  integration_stats: StudyStats
}

export interface FirstCall {
  since: string
  first_call: string | null
  agent_id: string | null
  minutes: number | null
}

export const api = {
  info: () => apiGet<AppInfo>('/info'),
  checkUpdates: () => apiJson<UpdateInfo>('POST', '/updates/check'),
  savePdf: async (kind: 'lab' | 'dashboard' | 'audit', pdf: Blob) =>
    (await (await request('POST', `/reports/${kind}/pdf?open=true`, pdf)).json()) as { path: string; opened: boolean },
  providers: () => apiGet<ProviderStatus[]>('/models/providers'),
  models: () => apiGet<ModelList>('/models'),
  conversations: () => apiGet<Conversation[]>('/chat/conversations'),
  createConversation: (model?: string) =>
    apiJson<Conversation>('POST', '/chat/conversations', model ? { model } : {}),
  study: () => apiGet<StudyResults>('/study'),
  studySus: (body: {
    participant: string
    role: string
    answers: number[]
    tasks: { task: number; done: boolean; note: string }[]
  }) => apiJson<{ participant: string; role: string; score: number }>('POST', '/study/sus', body),
  studyIntegration: (body: { participant: string; start: string; first_call: string; note: string }) =>
    apiJson<{ minutes: number }>('POST', '/study/integration', body),
  studyFirstCall: (since: string) => apiGet<FirstCall>(`/study/first-call?since=${encodeURIComponent(since)}`),
  injectSuggestions: (id: string, lang: string) =>
    apiGet<InjectSuggestions>(`/chat/conversations/${id}/inject-suggestions?lang=${encodeURIComponent(lang)}`),
  conversation: (id: string) =>
    apiGet<{ conversation: Conversation; messages: ChatMessage[] }>(`/chat/conversations/${id}`),
  updateConversation: (id: string, patch: { title?: string; model?: string }) =>
    apiJson<Conversation>('PATCH', `/chat/conversations/${id}`, patch),
  deleteConversation: (id: string) => apiJson<void>('DELETE', `/chat/conversations/${id}`),
  deleteAttachment: (conversationId: string, id: string) =>
    apiJson<void>('DELETE', `/chat/conversations/${conversationId}/attachments/${id}`),
  resources: () => apiGet<ResourceReport>('/resources'),
  uiPreferences: () => apiGet<UiPreferences>('/ui-preferences'),
  saveUiPreferences: (patch: Partial<UiPreferences>) =>
    apiJson<UiPreferences>('PUT', '/ui-preferences', patch),
  onboarding: () => apiGet<OnboardingState>('/onboarding'),
  protection: () => apiGet<ProtectionStatus>('/protection'),
  setChatProtection: (on: boolean) => apiJson<ProtectionStatus>('PUT', '/protection/chat', { on }),
  demoMode: () => apiGet<DemoStatus>('/demo-mode'),
  setDemoMode: (active: boolean, minutes: number, reason: string) =>
    apiJson<DemoStatus>('PUT', '/demo-mode', { active, minutes, reason }),
  setFeedback: (runId: string, kind: FeedbackKind, note = '') =>
    apiJson<{ kind: FeedbackKind }>('PUT', `/runs/${runId}/feedback`, { kind, note }),
  clearFeedback: (runId: string) => apiJson<void>('DELETE', `/runs/${runId}/feedback`),
  exportFeedback: () =>
    apiJson<{ path: string; count: number; skipped: number; opened: boolean }>(
      'POST',
      '/feedback/export?open=true',
    ),
  completeOnboarding: (chatModel: string, profile: PolicyProfile) =>
    apiJson<OnboardingState>('POST', '/onboarding/complete', { chat_model: chatModel, profile }),
  resetOnboarding: () => apiJson<OnboardingState>('POST', '/onboarding/reset'),
  classifier: () => apiGet<ClassifierStatus>('/classifier'),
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
  policyFiles: () => apiGet<PolicyFileView[]>('/policies/files'),
  validatePolicyFile: (name: string, content: string) =>
    apiJson<PolicyValidation>('POST', `/policies/files/validate${query({ name })}`, { content }),
  savePolicyFile: (name: string, content: string, baseSha256: string) =>
    apiJson<PolicyValidation>('PUT', `/policies/files${query({ name })}`, {
      content,
      base_sha256: baseSha256,
    }),
  externalProviders: () => apiGet<ExternalProvider[]>('/providers/external'),
  addExternalProvider: (body: { name: string; base_url: string; api_key: string | null }) =>
    apiJson<ProviderStatus>('POST', '/providers/external', body),
  testExternalProvider: (name: string) =>
    apiJson<ProviderStatus>('POST', `/providers/external/${encodeURIComponent(name)}/test`),
  removeExternalProvider: (name: string) =>
    apiJson<void>('DELETE', `/providers/external/${encodeURIComponent(name)}`),
  dashboard: (period: DashboardPeriod, agentId?: string) =>
    apiGet<DashboardData>(`/dashboard${query({ period, agent_id: agentId })}`),
  runs: (limit = 50, verdict?: Verdict) => apiGet<RunItem[]>(`/runs${query({ limit, verdict })}`),
  run: (id: string) => apiGet<{ run: RunSummary; events: AuditEvent[] }>(`/runs/${id}`),
  auditEvents: (f: AuditFilter) => apiGet<AuditEvent[]>(`/audit/events${query(f)}`),
  auditRules: () => apiGet<string[]>('/audit/rules'),
  verifyAudit: () => apiJson<AuditVerification>('POST', '/audit/verify'),
  approvals: () => apiGet<ToolCallView[]>('/approvals'),
  toolCalls: (state?: CallState) =>
    apiGet<ToolCallView[]>(state ? `/tool-calls?state=${state}` : '/tool-calls'),
  callContext: (id: string) => apiGet<ContextView[]>(`/tool-calls/${id}/context`),
  decide: (id: string, approve: boolean, comment?: string) =>
    apiJson<ToolCallView>('POST', `/approvals/${id}/decision`, { approve, comment: comment || null }),
  agents: () => apiGet<AgentView[]>('/agents'),
  killAgent: (id: string, reason?: string) =>
    apiJson<AgentView>('POST', `/agents/${encodeURIComponent(id)}/kill`, { reason: reason || null }),
  quarantineAgent: (id: string, on: boolean) =>
    apiJson<AgentView>('POST', `/agents/${encodeURIComponent(id)}/${on ? 'quarantine' : 'release'}`),
  resumeAgent: (id: string) => apiJson<AgentView>('POST', `/agents/${encodeURIComponent(id)}/resume`),
  agentConnection: () => apiGet<{ url: string; token: string; busy_port?: number | null }>('/agent-connection'),
  policies: () => apiGet<PolicyView>('/policies'),
  activatePolicy: (profile: PolicyProfile) =>
    apiJson<PolicyView>('PUT', '/policies/active', { profile }),
  evalDatasets: () => apiGet<DatasetInfo[]>('/eval/datasets'),
  evalRuns: () => apiGet<EvalRunSummary[]>('/eval/runs'),
  evalReport: (id: string) => apiGet<EvalReport>(`/eval/runs/${id}`),
  deleteEvalRun: (id: string) => apiJson<void>('DELETE', `/eval/runs/${id}`),
  exportEvalRun: (
    id: string,
    body: { format: 'html' | 'csv' | 'json'; lang: 'ro' | 'en'; open: boolean },
  ) => apiJson<{ path: string; opened: boolean }>('POST', `/eval/runs/${id}/export`, body),
}

/** Test helper: forget the cached token. */
export function resetTokenCache(): void {
  tokenPromise = null
}
