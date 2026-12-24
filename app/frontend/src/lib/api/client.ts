// The local SPIA service (/api/v1): token, requests, streams.
//
// Token handling (ARCHITECTURE §6.4): the desktop shell hands the UI token to the page after
// each load (spia_app/desktop.py, give_token); in development the Vite proxy attaches it, so
// the page never sees it.

import { SseParser } from '../sse'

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

export function getToken(): Promise<string | null> {
  tokenPromise ??= readShellToken()
  return tokenPromise
}

export async function request(method: string, path: string, body?: unknown, signal?: AbortSignal) {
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

export async function apiJson<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await request(method, path, body)
  return (response.status === 204 ? undefined : await response.json()) as T
}

/** Read an SSE response and call `onEvent` for every event until the stream ends. `onHeard` is
 *  called for everything that arrives, comments included. */
export async function readStream<E>(response: Response, onEvent: (event: E) => void, onHeard?: () => void) {
  if (!response.body) throw new ApiError('generic', 'empty stream')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  const parser = new SseParser()
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    onHeard?.()
    for (const ev of parser.feed(value)) {
      onEvent({ type: ev.event, ...(JSON.parse(ev.data) as object) } as E)
    }
  }
}

export function query(params: object): string {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') q.set(k, String(v))
  const text = q.toString()
  return text ? `?${text}` : ''
}

/** Test helper: forget the cached token. */
export function resetTokenCache(): void {
  tokenPromise = null
}
