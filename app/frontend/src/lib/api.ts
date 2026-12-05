// Client for the local SPIA service (/api/v1).
//
// Token handling (ARCHITECTURE §6.4): inside the desktop window the UI token comes from the
// pywebview bridge; in development the Vite proxy attaches it, so the page never sees it.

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

interface PywebviewWindow {
  pywebview?: { api?: { get_token?: () => Promise<string> } }
}

const BRIDGE_TIMEOUT_MS = 3000
let tokenPromise: Promise<string | null> | null = null

function readBridgeToken(): Promise<string | null> {
  const win = window as unknown as PywebviewWindow
  const fromApi = () => win.pywebview?.api?.get_token?.() ?? Promise.resolve(null)
  if (win.pywebview?.api?.get_token) return fromApi()
  if (import.meta.env.DEV) return Promise.resolve(null)
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(null), BRIDGE_TIMEOUT_MS)
    window.addEventListener(
      'pywebviewready',
      () => {
        window.clearTimeout(timer)
        void fromApi().then(resolve)
      },
      { once: true },
    )
  })
}

function getToken(): Promise<string | null> {
  tokenPromise ??= readBridgeToken()
  return tokenPromise
}

export async function apiGet<T>(path: string): Promise<T> {
  const token = await getToken()
  let response: Response
  try {
    response = await fetch(`/api/v1${path}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
  } catch {
    throw new ApiError('network', 'network error')
  }
  if (response.status === 401) throw new ApiError('unauthorized', 'unauthorized')
  if (!response.ok) throw new ApiError('generic', `HTTP ${response.status}`)
  return (await response.json()) as T
}

export const api = {
  providers: () => apiGet<ProviderStatus[]>('/models/providers'),
  models: () => apiGet<ModelList>('/models'),
}

/** Test helper: forget the cached token. */
export function resetTokenCache(): void {
  tokenPromise = null
}
