import { useCallback, useLayoutEffect, useRef } from 'react'

/** The same function at every render, always running the newest version: a `memo` component
 *  that receives it is not drawn again for nothing. Only for event handlers. */
export function useStable<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const newest = useRef(fn)
  useLayoutEffect(() => {
    newest.current = fn
  })
  return useCallback((...args: A) => newest.current(...args), [])
}
