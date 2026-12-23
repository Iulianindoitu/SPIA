import { useEffect, useRef } from 'react'

import { hashParam, type ScreenId, screenFromHash } from '../screens/registry'

/** Something another place asked of this screen through the address: `#/chat/<conversation>`,
 *  `#/lab/run`. It is taken out of the address, so the same thing can be asked again. */
export function useAddressTask(screen: ScreenId, run: (param: string) => void): void {
  const latest = useRef(run)
  useEffect(() => {
    latest.current = run
  })
  useEffect(() => {
    const check = () => {
      const { hash } = window.location
      const param = hashParam(hash)
      if (param === null || screenFromHash(hash) !== screen) return
      window.history.replaceState(null, '', `#/${screen}`)
      latest.current(param)
    }
    check()
    window.addEventListener('hashchange', check)
    return () => window.removeEventListener('hashchange', check)
  }, [screen])
}
