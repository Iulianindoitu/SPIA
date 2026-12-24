import { useSyncExternalStore } from 'react'

import { api, type ProtectionStatus } from './api'
import { live } from './live'

/** The service's protection state, shared by the sidebar and the chat, so two places can never
 *  disagree. `failed` = the service did not answer: the last good value is NOT kept, because a
 *  security product must not show "protected" when it does not know. */
export interface ProtectionView {
  status: ProtectionStatus | null
  failed: boolean
}

export const PROTECTION_POLL_MS = 3_000
const ANSWER_MS = 5_000 // a service that hangs is a service that did not answer
const EMPTY: ProtectionView = { status: null, failed: false }
let view = EMPTY
let timer: ReturnType<typeof setInterval> | undefined
let request = 0 // a slow answer must not overwrite a newer one (a poll against the switch)
const listeners = new Set<() => void>()

function publish(next: ProtectionView): void {
  view = next
  listeners.forEach((notify) => notify())
}

function inTime<T>(answer: Promise<T>): Promise<T> {
  let late: ReturnType<typeof setTimeout>
  const timeout = new Promise<never>((_, reject) => {
    late = setTimeout(() => reject(new Error('no answer')), ANSWER_MS)
  })
  return Promise.race([answer, timeout]).finally(() => clearTimeout(late))
}

let waiting = 0 // questions without an answer yet

async function run(call: () => Promise<ProtectionStatus>): Promise<boolean> {
  const mine = ++request
  waiting++
  let next: ProtectionView
  try {
    const status = await inTime(call())
    next = typeof status?.level === 'string' ? { status, failed: false } : { status: null, failed: true }
  } catch {
    next = { status: null, failed: true }
  }
  waiting--
  const ok = !next.failed
  const streamed = live.get('protection')
  if (!ok && streamed) next = { status: streamed, failed: false } // the service is there: it still says so
  if (mine === request && listeners.size > 0) publish(next)
  return ok
}

/** S2 can be installed (or tried again) only in these states. */
export const canInstallS2 = (s: ProtectionStatus) => s.s2_state === 'not_installed' || s.s2_state === 'error'

export const refreshProtection = () => run(api.protection)

/** Chat protection ON/OFF. Kept by the service for this session only; every start is ON. */
export const setChatProtection = (on: boolean) => run(() => api.setChatProtection(on))

/** The stream says it by itself (lib/live.ts). Without the stream, or when it stops, the
 *  service is asked at once and then periodically; a hidden window asks nothing. */
let following: 'stream' | 'polling' | 'hidden' | null = null
let seen: ProtectionStatus | undefined // the last one sent; the switch may have answered since

function update(): void {
  const status = live.get('protection')
  const next = document.hidden ? 'hidden' : status ? 'stream' : 'polling'
  if (next !== following) {
    clearInterval(timer)
    following = next
    if (next === 'polling') {
      void refreshProtection()
      // One question at a time: a new one would cancel the one that is about to be given up.
      timer = setInterval(() => waiting || void refreshProtection(), PROTECTION_POLL_MS)
    }
  }
  if (next === 'stream' && status && status !== seen) {
    request++ // an answer still on its way is older
    publish({ status, failed: false })
  }
  seen = status
}

let stopLive: (() => void) | undefined

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (listeners.size === 1) {
    stopLive = live.subscribe(update)
    document.addEventListener('visibilitychange', update)
    update()
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      stopLive?.()
      document.removeEventListener('visibilitychange', update)
      clearInterval(timer)
      following = null
      seen = undefined
      view = EMPTY
    }
  }
}

export const useProtection = (): ProtectionView => useSyncExternalStore(subscribe, () => view)
