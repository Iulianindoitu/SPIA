import { useEffect, useRef, useState } from 'react'

/** Animates a number from its previous value to `target` (ease-out, ~600 ms). With reduced
 *  motion, or in tests without requestAnimationFrame, the target is shown at once. */
export function useCountUp(target: number, ms = 600): number {
  const [value, setValue] = useState(target)
  const from = useRef(target)

  useEffect(() => {
    const reduce = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const start = from.current
    from.current = target
    if (reduce || typeof requestAnimationFrame !== 'function' || start === target) {
      const id = setTimeout(() => setValue(target), 0)
      return () => clearTimeout(id)
    }
    let frame = 0
    const t0 = performance.now()
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / ms)
      const eased = 1 - (1 - k) ** 3
      setValue(start + (target - start) * eased)
      if (k < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [target, ms])

  return value
}
