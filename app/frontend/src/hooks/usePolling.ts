import { useCallback, useEffect, useRef, useState } from 'react'

import { ApiError } from '../lib/api'

export interface Polled<T> {
  data: T | null
  error: ApiError | null
  loading: boolean
  refresh: () => void
}

/** Calls `fetcher` now and every `intervalMs`; keeps the last good value on transient errors. */
export function usePolling<T>(fetcher: () => Promise<T>, intervalMs: number): Polled<T> {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [loading, setLoading] = useState(true)
  const fetcherRef = useRef(fetcher)

  useEffect(() => {
    fetcherRef.current = fetcher
  }, [fetcher])

  // State is only updated after the request settles, never synchronously inside the effect.
  const load = useCallback(async () => {
    try {
      const value = await fetcherRef.current()
      setData(value)
      setError(null)
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError('generic', String(err)))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
    const id = window.setInterval(() => void load(), intervalMs)
    return () => window.clearInterval(id)
  }, [load, intervalMs])

  const refresh = useCallback(() => {
    setLoading(true)
    void load()
  }, [load])

  return { data, error, loading, refresh }
}
