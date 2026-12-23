import { useEffect } from 'react'

import { createPref } from './usePref'

export type Theme = 'light' | 'dark'

// Until one is chosen, the theme follows Windows.
const pref = createPref('theme', ['light', 'dark'], () =>
  globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
)

export function setTheme(theme: Theme): void {
  if (theme === pref.get()) return
  const page = document.documentElement.classList
  page.add('theme-fade')
  setTimeout(() => page.remove('theme-fade'), 250)
  pref.set(theme)
}

export const toggleTheme = () => setTheme(pref.get() === 'dark' ? 'light' : 'dark')

export function useTheme(): Theme {
  const theme = pref.use()
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
  }, [theme])
  return theme
}
