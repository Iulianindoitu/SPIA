import { useCallback, useEffect, useState } from 'react'

import { saveUiPrefs } from '../lib/uiPrefs'

export type Theme = 'light' | 'dark'
const STORAGE_KEY = 'spia.theme'

function initialTheme(): Theme {
  const stored = globalThis.localStorage?.getItem(STORAGE_KEY)
  if (stored === 'light' || stored === 'dark') return stored
  return globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function useTheme(): { theme: Theme; toggle: () => void } {
  const [theme, setTheme] = useState<Theme>(initialTheme)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    globalThis.localStorage?.setItem(STORAGE_KEY, theme)
  }, [theme])

  const toggle = useCallback(() => {
    const next = theme === 'dark' ? 'light' : 'dark'
    const page = document.documentElement.classList
    page.add('theme-fade')
    setTimeout(() => page.remove('theme-fade'), 250)
    setTheme(next)
    saveUiPrefs({ theme: next })
  }, [theme])
  return { theme, toggle }
}
