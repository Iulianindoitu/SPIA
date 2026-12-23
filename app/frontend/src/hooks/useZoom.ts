import { useEffect } from 'react'

import { createPref } from './usePref'

export const ZOOMS = ['90', '100', '110', '125'] as const
export type Zoom = (typeof ZOOMS)[number]

const pref = createPref('zoom', ZOOMS, () => '100')
export const setZoom = pref.set
export const useZoom = pref.use

const PRESENTING = 1.2

/** Applies the size of the interface to the whole page, dialogs and tooltips included;
 *  a presentation adds 20%. */
export function useApplyZoom(presenting = false): void {
  const zoom = (Number(useZoom()) / 100) * (presenting ? PRESENTING : 1)
  useEffect(() => {
    document.documentElement.style.setProperty('zoom', zoom === 1 ? '' : String(zoom))
  }, [zoom])
}
