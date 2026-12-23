import { useEffect, useRef } from 'react'

import i18n, { type Language, setLanguage } from '../i18n'
import { SCREENS } from '../screens/registry'
import { toggleTheme } from './useTheme'

export const toggleLanguage = () => setLanguage((i18n.language === 'ro' ? 'en' : 'ro') satisfies Language)

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || !!target.shadowRoot || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))

/** Shortcuts of the whole application. Ctrl+B is in useSidebar, Escape in useDialog. */
export function useShortcuts({ onPalette, onHelp }: { onPalette: () => void; onHelp: () => void }): void {
  const handlers = useRef({ onPalette, onHelp })
  useEffect(() => {
    handlers.current = { onPalette, onHelp }
  })
  useEffect(() => {
    const action = (e: KeyboardEvent): (() => void) | undefined => {
      const key = e.key.toLowerCase()
      if (e.altKey || e.metaKey) return // AltGr types characters: ă on some keyboards
      if (e.ctrlKey && !e.shiftKey && key === 'k') return handlers.current.onPalette
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return // answer it first
      if (e.ctrlKey && e.shiftKey) return { t: toggleTheme, l: toggleLanguage }[key]
      if (e.ctrlKey) {
        const screen = /^Digit[1-9]$/.test(e.code) && SCREENS.filter((s) => !s.hidden)[Number(e.code.slice(5)) - 1]
        return screen ? () => void (window.location.hash = `#/${screen.id}`) : undefined
      }
      if (e.key === '?' && !typing(e.target)) return handlers.current.onHelp
    }
    const onKey = (e: KeyboardEvent) => {
      const run = e.repeat ? undefined : action(e)
      if (!run) return
      e.preventDefault()
      run()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
