import { api, type UiPreferences } from './api'

// Theme, language, accent and the other choices about the interface. The page reads them from localStorage, but the desktop window is
// private (pywebview) and forgets it at every start, so the service keeps a copy in
// preferences.json. Cosmetic only: every failure is ignored and the defaults apply.
const KEY: Record<keyof UiPreferences, string> = {
  theme: 'spia.theme',
  language: 'spia.language',
  accent: 'spia.accent',
  sidebar: 'spia.sidebar',
  zoom: 'spia.zoom',
  notifications: 'spia.notifications',
  updates: 'spia.updates',
}
const START_WAIT_MS = 1_500

export function saveUiPrefs(patch: Partial<UiPreferences>): void {
  store(patch)
  void api.saveUiPreferences(patch).catch(() => {})
}

/** Before the first render, so the window does not open in the wrong theme and then change. */
export async function loadUiPrefs(): Promise<void> {
  const late = new Promise<null>((resolve) => setTimeout(() => resolve(null), START_WAIT_MS))
  const saved = await Promise.race([api.uiPreferences().catch(() => null), late])
  if (saved) store(saved)
}

function store(values: Partial<UiPreferences>): void {
  for (const key of Object.keys(KEY) as (keyof UiPreferences)[]) {
    const value = values[key]
    if (value) globalThis.localStorage?.setItem(KEY[key], value)
  }
}
