import { useCallback, useEffect, useState } from 'react'

import { saveUiPrefs } from '../lib/uiPrefs'

const STORAGE_KEY = 'spia.sidebar'

/** Sidebar expanded or reduced to icons; also toggled with Ctrl+B. */
export function useSidebar(): { collapsed: boolean; toggle: () => void } {
  const [collapsed, setCollapsed] = useState(() => globalThis.localStorage?.getItem(STORAGE_KEY) === 'collapsed')
  const toggle = useCallback(() => {
    setCollapsed(!collapsed)
    saveUiPrefs({ sidebar: collapsed ? 'expanded' : 'collapsed' })
  }, [collapsed])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey || e.repeat || e.key.toLowerCase() !== 'b') return
      e.preventDefault()
      toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggle])

  return { collapsed, toggle }
}
