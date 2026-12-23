import { useSyncExternalStore } from 'react'

import type { UiPreferences } from '../lib/api'
import { saveUiPrefs } from '../lib/uiPrefs'

const listeners = new Set<() => void>()
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** One preference shared by every component that shows it (top bar, Settings, command palette).
 *  The value lives in localStorage, and the service keeps a copy (lib/uiPrefs.ts). */
export function createPref<K extends keyof UiPreferences>(
  key: K,
  values: readonly NonNullable<UiPreferences[K]>[],
  fallback: () => NonNullable<UiPreferences[K]>,
) {
  type Value = NonNullable<UiPreferences[K]>
  const get = (): Value => {
    const stored = globalThis.localStorage?.getItem(`spia.${key}`)
    return values.find((v) => v === stored) ?? fallback()
  }
  const set = (value: Value) => {
    saveUiPrefs({ [key]: value })
    listeners.forEach((fn) => fn())
  }
  return { get, set, use: () => useSyncExternalStore(subscribe, get) }
}
