import { useEffect, useState } from 'react'

import { PRESENT, TOGGLE_PROTECTION } from '../lib/events'

/** Presentation mode: F11, Settings or the palette start it; Escape or F11 end it. */
export function usePresentation(): [boolean, () => void] {
  const [on, setOn] = useState(false)
  useEffect(() => {
    const start = () => setOn(true)
    const stop = () => setOn(false)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F11') {
        e.preventDefault()
        if (!e.repeat) setOn((v) => !v)
      }
      // An open dialog takes Escape first (useDialog marks it as handled).
      if (e.key === 'Escape' && !e.defaultPrevented) setOn(false)
    }
    window.addEventListener(PRESENT, start)
    // The switch of the protection asks its question from the top bar.
    window.addEventListener(TOGGLE_PROTECTION, stop)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener(PRESENT, start)
      window.removeEventListener(TOGGLE_PROTECTION, stop)
      window.removeEventListener('keydown', onKey)
    }
  }, [])
  return [on, () => setOn(false)]
}
