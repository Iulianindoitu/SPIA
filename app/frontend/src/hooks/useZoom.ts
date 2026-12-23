import { useEffect } from 'react'

import { createPref } from './usePref'

export const ZOOMS = ['90', '100', '110', '125'] as const
export type Zoom = (typeof ZOOMS)[number]

const pref = createPref('zoom', ZOOMS, () => '100')
export const setZoom = pref.set
export const useZoom = pref.use

/** Applies the size of the interface to the whole page, dialogs and tooltips included. */
export function useApplyZoom(): void {
  const zoom = Number(useZoom()) / 100
  useEffect(() => {
    document.documentElement.style.setProperty('zoom', zoom === 1 ? '' : String(zoom))
  }, [zoom])
}
