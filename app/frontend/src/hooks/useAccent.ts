import { useState } from 'react'

import { saveUiPrefs } from '../lib/uiPrefs'

export const ACCENTS = ['blue', 'teal', 'indigo'] as const
export type Accent = (typeof ACCENTS)[number]

const STORAGE_KEY = 'spia.accent'

function storedAccent(): Accent {
  const stored = globalThis.localStorage?.getItem(STORAGE_KEY)
  return ACCENTS.find((a) => a === stored) ?? 'blue'
}

/** The colours themselves are in styles/tokens.css, under [data-accent]. */
export function applyAccent(accent: Accent = storedAccent()): void {
  document.documentElement.dataset.accent = accent
}

export function useAccent(): [Accent, (accent: Accent) => void] {
  const [accent, setAccent] = useState<Accent>(storedAccent)
  const choose = (next: Accent) => {
    setAccent(next)
    applyAccent(next)
    saveUiPrefs({ accent: next })
  }
  return [accent, choose]
}
