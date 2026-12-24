// Ollama, external providers, the S2 classifier and the use of this computer.

import { apiGet, apiJson, readStream, request } from './client'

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

export interface ExternalProvider {
  name: string
  base_url: string
  models: string[]
  has_key: boolean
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
  await readStream<PullEvent>(response, onEvent)
}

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
  await readStream<InstallEvent>(response, onEvent)
}

export const modelsApi = {
  providers: () => apiGet<ProviderStatus[]>('/models/providers'),
  models: () => apiGet<ModelList>('/models'),
  resources: () => apiGet<ResourceReport>('/resources'),
  classifier: () => apiGet<ClassifierStatus>('/classifier'),
  externalProviders: () => apiGet<ExternalProvider[]>('/providers/external'),
  addExternalProvider: (body: { name: string; base_url: string; api_key: string | null }) =>
    apiJson<ProviderStatus>('POST', '/providers/external', body),
  testExternalProvider: (name: string) =>
    apiJson<ProviderStatus>('POST', `/providers/external/${encodeURIComponent(name)}/test`),
  removeExternalProvider: (name: string) =>
    apiJson<void>('DELETE', `/providers/external/${encodeURIComponent(name)}`),
}
