import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from './api'
import { loadUiPrefs } from './uiPrefs'

describe('loadUiPrefs', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.useRealTimers())

  it('brings back what the service kept, without erasing what was never chosen there', async () => {
    localStorage.setItem('spia.language', 'en')
    vi.spyOn(api, 'uiPreferences').mockResolvedValue({ theme: 'dark', language: null, accent: 'teal', sidebar: null, zoom: null })
    await loadUiPrefs()
    expect(localStorage.getItem('spia.theme')).toBe('dark')
    expect(localStorage.getItem('spia.accent')).toBe('teal')
    expect(localStorage.getItem('spia.language')).toBe('en')
  })

  it('never keeps the window from opening: errors are ignored, a silent service waits 1.5 s', async () => {
    const call = vi.spyOn(api, 'uiPreferences').mockRejectedValue(new Error('down'))
    await expect(loadUiPrefs()).resolves.toBeUndefined()
    vi.useFakeTimers()
    call.mockReturnValue(new Promise(() => {}))
    const done = vi.fn()
    void loadUiPrefs().then(done)
    await vi.advanceTimersByTimeAsync(1_499)
    expect(done).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(done).toHaveBeenCalled()
  })
})
