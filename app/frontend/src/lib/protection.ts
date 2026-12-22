import { useSyncExternalStore } from 'react'

import { api, type ProtectionStatus } from './api'

/** The service's protection state, shared by the sidebar and the chat, so two places can never
 *  disagree. `failed` = the service did not answer: the last good value is NOT kept, because a
 *  security product must not show "protected" when it does not know. */
export interface ProtectionView {
  status: ProtectionStatus | null
  failed: boolean
}

export const PROTECTION_POLL_MS = 3_000
const EMPTY: ProtectionView = { status: null, failed: false }
let view = EMPTY
let timer: ReturnType<typeof setInterval> | undefined
let request = 0 // a slow answer must not overwrite a newer one (a poll against the switch)
const listeners = new Set<() => void>()

function publish(next: ProtectionView): void {
  view = next
  listeners.forEach((notify) => notify())
}

async function run(call: () => Promise<ProtectionStatus>): Promise<boolean> {
  const mine = ++request
  let next: ProtectionView
  try {
    const status = await call()
    next = typeof status?.level === 'string' ? { status, failed: false } : { status: null, failed: true }
  } catch {
    next = { status: null, failed: true }
  }
  if (mine === request && listeners.size > 0) publish(next)
  return !next.failed
}

/** S2 can be installed (or tried again) only in these states. */
export const canInstallS2 = (s: ProtectionStatus) => s.s2_state === 'not_installed' || s.s2_state === 'error'

export const refreshProtection = () => run(api.protection)

/** Chat protection ON/OFF. Kept by the service for this session only; every start is ON. */
export const setChatProtection = (on: boolean) => run(() => api.setChatProtection(on))

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (listeners.size === 1) {
    void refreshProtection()
    timer = setInterval(() => void refreshProtection(), PROTECTION_POLL_MS)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      clearInterval(timer)
      view = EMPTY
    }
  }
}

export const useProtection = (): ProtectionView => useSyncExternalStore(subscribe, () => view)
