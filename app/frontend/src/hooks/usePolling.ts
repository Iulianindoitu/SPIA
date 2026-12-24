import { useCallback, useEffect, useRef, useState } from 'react'

import { ApiError } from '../lib/api'
import { live, type LiveData } from '../lib/live'

export interface Polled<T> {
  data: T | null
  error: ApiError | null
  loading: boolean
  refresh: () => void
}

/** What the stream says about `T`: the value itself, or only that the log has grown. */
type Topic<T> = 'log' | { [K in keyof LiveData]: LiveData[K] extends T ? K : never }[keyof LiveData]

/** With the stream, a list is still read again this often: a period such as "24 h" moves. */
export const SLOW_MS = 60_000

/** Calls `fetcher` now and every `intervalMs`; keeps the last good value on transient errors.
 *
 *  With a `topic`, while the stream of the service is alive (lib/live.ts) there is nothing to
 *  ask periodically: the value comes from the stream or, for 'log', is read again after a new
 *  event, at most once per `intervalMs`. A hidden window asks nothing. */
export function usePolling<T>(fetcher: () => Promise<T>, intervalMs: number, topic?: Topic<T>): Polled<T> {
  // What the stream already said is shown at once, without a skeleton.
  const [data, setData] = useState<T | null>(() => (topic && topic !== 'log' ? ((live.get(topic) as T) ?? null) : null))
  const [error, setError] = useState<ApiError | null>(null)
  const [loading, setLoading] = useState(data === null)
  const fetcherRef = useRef(fetcher)
  const pushes = useRef(0) // an answer asked for before a push is older than it

  useEffect(() => {
    fetcherRef.current = fetcher
  }, [fetcher])

  // State is only updated after the request settles, never synchronously inside the effect.
  const load = useCallback(async () => {
    const before = pushes.current
    try {
      const value = await fetcherRef.current()
      if (before !== pushes.current) return
      setData(value)
      setError(null)
    } catch (err) {
      if (before === pushes.current) setError(err instanceof ApiError ? err : new ApiError('generic', String(err)))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let mode: 'hidden' | 'polling' | 'log' | 'pushed' | null = null
    let interval: number | undefined
    let soon: number | undefined
    let asked = 0
    let seen: unknown

    const ask = () => {
      window.clearTimeout(soon)
      soon = undefined
      asked = Date.now()
      void load()
    }
    const every = (ms: number) => {
      interval = window.setInterval(ask, ms)
    }
    const update = () => {
      const value = topic && live.get(topic)
      const next = document.hidden ? 'hidden' : value === undefined ? 'polling' : topic === 'log' ? 'log' : 'pushed'
      if (next !== mode) {
        window.clearInterval(interval)
        window.clearTimeout(soon)
        soon = seen = undefined
        mode = next
        if (next === 'polling') {
          ask()
          every(intervalMs)
        } else if (next === 'log') every(SLOW_MS)
      }
      if (value === undefined || value === seen) return
      if (next === 'pushed') {
        pushes.current++
        setData(value as T)
        setError(null)
        setLoading(false)
      } else if (next === 'log' && soon === undefined) {
        const wait = asked + intervalMs - Date.now()
        if (wait > 0) soon = window.setTimeout(ask, wait)
        else ask()
      }
      seen = value
    }

    update()
    const stop = topic && live.subscribe(update)
    document.addEventListener('visibilitychange', update)
    return () => {
      stop?.()
      document.removeEventListener('visibilitychange', update)
      window.clearInterval(interval)
      window.clearTimeout(soon)
    }
  }, [load, intervalMs, topic])

  const refresh = useCallback(() => {
    setLoading(true)
    void load()
  }, [load])

  return { data, error, loading, refresh }
}
