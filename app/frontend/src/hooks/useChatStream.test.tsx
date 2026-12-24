import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import type { ChatEvent, ChatMessage } from '../lib/api'
import { useChatStream } from './useChatStream'

const reply = { id: 'a1', role: 'assistant', content: '', status: 'streaming' } as unknown as ChatMessage

let frames: FrameRequestCallback[]
const nextFrame = () => act(() => frames.splice(0).forEach((draw) => draw(0)))

beforeEach(() => {
  frames = []
  vi.stubGlobal('requestAnimationFrame', (draw: FrameRequestCallback) => frames.push(draw))
  vi.stubGlobal('cancelAnimationFrame', () => void frames.splice(0))
})
afterEach(() => vi.unstubAllGlobals())

/** A hook with an answer on its way: what the service sends, and how the call ends. */
function start() {
  let drawn = 0
  const { result, unmount } = renderHook(() => {
    drawn++
    return useChatStream()
  })
  let send: (event: ChatEvent) => void = () => {}
  let end: (error?: unknown) => void = () => {}
  let signal: AbortSignal | undefined
  let finished: Promise<void> = Promise.resolve()
  act(() => {
    finished = result.current.run((onEvent, s) => {
      send = onEvent
      signal = s
      return new Promise((resolve, reject) => {
        end = (error) => (error ? reject(error) : resolve())
        s.addEventListener('abort', () => reject(new DOMException('', 'AbortError')))
      })
    })
  })
  act(() => send({ type: 'assistant', message: reply }))
  return {
    result,
    unmount,
    tokens: (...deltas: string[]) => act(() => deltas.forEach((delta) => send({ type: 'token', delta }))),
    send: (event: ChatEvent) => act(() => send(event)),
    end: (error?: unknown) => act(async () => (end(error), await finished)),
    stop: () => act(async () => (result.current.stop(), await finished)),
    text: () => result.current.messages.at(-1)?.content,
    drawn: () => drawn,
    signal: () => signal,
  }
}

it('draws the text once per frame, however many pieces have come', async () => {
  const chat = start()
  const before = chat.drawn()
  chat.tokens('Bu', 'nă ', 'ziua')
  expect(chat.drawn()).toBe(before)
  expect(frames).toHaveLength(1)
  nextFrame()
  expect(chat.text()).toBe('Bună ziua')
  expect(chat.drawn()).toBe(before + 1)
  chat.tokens('!')
  nextFrame()
  expect(chat.text()).toBe('Bună ziua!')
  await chat.end()
  expect(chat.result.current.streaming).toBe(false)
})

it('an event after the text finds the text already there', () => {
  const chat = start()
  chat.tokens('abc')
  chat.send({ type: 'error', key: 'provider.timeout', message: null })
  expect(chat.text()).toBe('abc')
  expect(chat.result.current.error).toBe('provider.timeoutHelp')
  expect(frames).toHaveLength(0) // nothing is drawn twice
})

it('what had come before "Stop" stays, marked as interrupted', async () => {
  const chat = start()
  chat.tokens('jumătate')
  await chat.stop()
  expect(chat.result.current.messages).toEqual([{ ...reply, content: 'jumătate', status: 'interrupted' }])
  expect(chat.result.current.streaming).toBe(false)
  expect(chat.result.current.error).toBeNull()
})

it('a finished answer is shown even if no frame is drawn (window in the background)', () => {
  const chat = start()
  chat.tokens('x')
  chat.send({ type: 'done', message: { ...reply, content: 'x, tot', status: 'complete' } })
  expect(chat.result.current.messages).toEqual([{ ...reply, content: 'x, tot', status: 'complete' }])
})

it('leaving the screen stops the answer', () => {
  const chat = start()
  chat.unmount()
  expect(chat.signal()?.aborted).toBe(true)
})
