import { type DemoStatus, type LiveEvent, type ProtectionStatus, type ProviderStatus, streamLive, type ToolCallView } from './api'

/** What the service sends by itself (GET /events), shared by the whole window. A value is here
 *  only while the stream is alive: when it stops, everything is forgotten, so nothing can show
 *  an old state as the present one, and whoever needs it asks again (usePolling, protection). */
export interface LiveData {
  protection: ProtectionStatus
  demo: DemoStatus
  approvals: ToolCallView[]
  providers: ProviderStatus[]
  /** The newest audit event: when it grows, lists of runs or calls may have changed. */
  log: number
}

/** The service sends at least a comment every 3 s. */
export const SILENT_MS = 8_000
const RETRY_MS = [1_000, 2_000, 5_000, 10_000]

let data: Partial<LiveData> = {}
const listeners = new Set<() => void>()

function publish(next: Partial<LiveData>): void {
  data = next
  listeners.forEach((notify) => notify())
}

const EMPTY: Partial<LiveData> = {}
const forget = () => {
  if (data !== EMPTY) publish(EMPTY)
}

function take(event: LiveEvent): void {
  if (event.type === 'approvals' || event.type === 'providers') publish({ ...data, [event.type]: event.items })
  else if (event.type === 'log') publish({ ...data, log: event.seq })
  else if (event.type === 'protection' || event.type === 'demo') {
    const { type, ...value } = event
    publish({ ...data, [type]: value })
  }
}

export const live = {
  get: <K extends keyof LiveData>(topic: K): LiveData[K] | undefined => data[topic],
  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  },
}

/** Follow the service until the returned function is called. Started once, in main.tsx: without
 *  it (tests, Storybook) every part of the window asks for itself. */
export function startLive(): () => void {
  let stream: AbortController | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let failures = 0

  async function follow(): Promise<void> {
    const mine = new AbortController()
    stream = mine
    let watchdog = setTimeout(() => mine.abort(), SILENT_MS)
    const heard = () => {
      clearTimeout(watchdog)
      watchdog = setTimeout(() => mine.abort(), SILENT_MS)
    }
    try {
      await streamLive(
        (event) => {
          if (mine.signal.aborted) return
          failures = 0
          take(event)
        },
        heard,
        mine.signal,
      )
    } catch {
      /* the reason does not matter: the parts of the window ask, and show what they find */
    }
    clearTimeout(watchdog)
    if (stream !== mine) return // stopped on purpose
    stream = null
    forget()
    timer = setTimeout(() => void follow(), RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)])
  }

  function stop(): void {
    clearTimeout(timer)
    const current = stream
    stream = null
    current?.abort()
    forget()
  }

  // Nobody looks at a hidden window; Windows notifications come from the service itself.
  const onVisibility = () => {
    stop()
    failures = 0
    if (!document.hidden) void follow()
  }
  document.addEventListener('visibilitychange', onVisibility)
  onVisibility()
  return () => {
    document.removeEventListener('visibilitychange', onVisibility)
    stop()
  }
}
