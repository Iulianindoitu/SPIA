import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { SLOW_MS, usePolling } from '../hooks/usePolling'
import { api, type ProtectionStatus, type ToolCallView } from './api'
import { live, SILENT_MS, startLive } from './live'
import { PROTECTION_POLL_MS, setChatProtection, useProtection } from './protection'

const STATUS = { level: 'protected', issues: [], chat_protected: true } as unknown as ProtectionStatus
const OFF: ProtectionStatus = { ...STATUS, level: 'chat_unprotected', chat_protected: false }

let streams: { send: (event: string, data: object) => void; comment: () => void; end: () => void; signal: AbortSignal }[]
let refuse = false
let hidden = false
let stop = () => {}

const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms))

beforeEach(() => {
  vi.useFakeTimers()
  streams = []
  refuse = false
  hidden = false
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
    if (refuse) return Promise.reject(new TypeError('refused'))
    const signal = init.signal as AbortSignal
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        const write = (text: string) => controller.enqueue(new TextEncoder().encode(text))
        signal.addEventListener('abort', () => controller.error(new DOMException('', 'AbortError')))
        streams.push({
          send: (event, data) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
          comment: () => write(': \n\n'),
          end: () => controller.close(),
          signal,
        })
      },
    })
    return Promise.resolve(new Response(body))
  })
})

afterEach(() => {
  stop()
  stop = () => {}
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function connect() {
  stop = startLive()
  await settle()
  return streams.at(-1)!
}

async function show(on: boolean) {
  hidden = !on
  document.dispatchEvent(new Event('visibilitychange'))
  await settle()
}

it('asks periodically without the stream, and stops when the stream brings the value', async () => {
  const ask = vi.fn(() => Promise.resolve<ToolCallView[]>([]))
  const { result } = renderHook(() => usePolling(ask, 1_000, 'approvals'))
  await settle(2_000)
  expect(ask).toHaveBeenCalledTimes(3)
  const stream = await connect()
  stream.send('approvals', { items: [{ id: 'c1' }] })
  await settle()
  expect(result.current.data).toEqual([{ id: 'c1' }])
  stream.comment()
  await settle(5_000)
  expect(ask).toHaveBeenCalledTimes(3)
})

it('an answer asked for before the stream spoke does not replace what it said', async () => {
  let answer: (value: ToolCallView[]) => void = () => {}
  const { result } = renderHook(() => usePolling(() => new Promise<ToolCallView[]>((r) => (answer = r)), 1_000, 'approvals'))
  const stream = await connect()
  stream.send('approvals', { items: [{ id: 'new' }] })
  await settle()
  answer([])
  await settle()
  expect(result.current.data).toEqual([{ id: 'new' }])
})

it('reads a list again after new events, at most once per interval', async () => {
  const stream = await connect()
  stream.send('log', { seq: 1 })
  await settle()
  const ask = vi.fn(() => Promise.resolve('list'))
  renderHook(() => usePolling(ask, 1_000, 'log'))
  await settle()
  expect(ask).toHaveBeenCalledTimes(1)
  for (let seq = 2; seq < 8; seq++) {
    stream.send('log', { seq })
    await settle(100)
  }
  expect(ask).toHaveBeenCalledTimes(1)
  await settle(500)
  expect(ask).toHaveBeenCalledTimes(2)
  // Nothing new: nothing to ask, except once in a while.
  const beats = setInterval(() => stream.comment(), 3_000)
  await settle(SLOW_MS - 2_000)
  expect(ask).toHaveBeenCalledTimes(2)
  await settle(2_000)
  expect(ask).toHaveBeenCalledTimes(3)
  clearInterval(beats)
})

it('a stream that goes silent is dropped, asked for again, and its values are forgotten', async () => {
  const ask = vi.fn(() => Promise.resolve<ToolCallView[]>([]))
  renderHook(() => usePolling(ask, 60_000, 'approvals'))
  const stream = await connect()
  stream.send('approvals', { items: [] })
  await settle()
  ask.mockClear()
  await settle(SILENT_MS)
  expect(stream.signal.aborted).toBe(true)
  expect(live.get('approvals')).toBeUndefined()
  expect(ask).toHaveBeenCalledTimes(1) // at once, not after the interval
  await settle(1_000)
  expect(streams).toHaveLength(2)
})

it('a hidden window has no stream and asks nothing; shown again, it is up to date at once', async () => {
  const ask = vi.fn(() => Promise.resolve<ToolCallView[]>([]))
  renderHook(() => usePolling(ask, 1_000, 'approvals'))
  const stream = await connect()
  await show(false)
  ask.mockClear()
  await settle(30_000)
  expect(stream.signal.aborted).toBe(true)
  expect(streams).toHaveLength(1)
  expect(ask).not.toHaveBeenCalled()
  await show(true)
  expect(ask).toHaveBeenCalledTimes(1)
  expect(streams).toHaveLength(2)
})

it('never shows "protected" after the stream stopped and the service does not answer', async () => {
  const ask = vi.spyOn(api, 'protection').mockResolvedValue(STATUS)
  const { result } = renderHook(() => useProtection())
  const stream = await connect()
  stream.send('protection', STATUS)
  await settle()
  ask.mockClear()
  await settle(PROTECTION_POLL_MS * 2)
  expect(ask).not.toHaveBeenCalled()
  expect(result.current).toEqual({ status: STATUS, failed: false })
  refuse = true
  ask.mockRejectedValue(new Error('refused'))
  stream.end()
  await settle()
  expect(result.current).toEqual({ status: null, failed: true })
})

it('a service that hangs counts as one that does not answer', async () => {
  vi.spyOn(api, 'protection').mockResolvedValueOnce(STATUS).mockReturnValue(new Promise(() => {}))
  const { result } = renderHook(() => useProtection())
  await settle()
  expect(result.current.status).toEqual(STATUS)
  await settle(PROTECTION_POLL_MS + 5_000)
  expect(result.current).toEqual({ status: null, failed: true })
})

it('the switch is not undone by an unrelated event', async () => {
  vi.spyOn(api, 'protection').mockResolvedValue(STATUS)
  vi.spyOn(api, 'setChatProtection').mockResolvedValue(OFF)
  const { result } = renderHook(() => useProtection())
  const stream = await connect()
  stream.send('protection', STATUS)
  await settle()
  await act(() => setChatProtection(false))
  stream.send('log', { seq: 9 })
  await settle()
  expect(result.current.status).toEqual(OFF)
})

it('a switch that fails leaves what the stream says, not "unknown" for ever', async () => {
  vi.spyOn(api, 'protection').mockResolvedValue(STATUS)
  vi.spyOn(api, 'setChatProtection').mockRejectedValue(new Error('refused'))
  const { result } = renderHook(() => useProtection())
  const stream = await connect()
  stream.send('protection', STATUS)
  await settle()
  let changed = true
  await act(async () => void (changed = await setChatProtection(false)))
  expect(changed).toBe(false)
  expect(result.current).toEqual({ status: STATUS, failed: false })
})
