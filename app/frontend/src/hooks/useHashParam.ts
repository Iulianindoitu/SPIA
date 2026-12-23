import { useSyncExternalStore } from 'react'

import { hashParam } from '../screens/registry'

const subscribe = (fn: () => void) => {
  window.addEventListener('hashchange', fn)
  return () => window.removeEventListener('hashchange', fn)
}

/** The part of the address after the screen, e.g. the section of Settings. */
export const useHashParam = () => useSyncExternalStore(subscribe, () => hashParam(window.location.hash))
