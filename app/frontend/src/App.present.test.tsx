import { act, fireEvent, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { usePresentation } from './hooks/usePresentation'
import { PRESENT, TOGGLE_PROTECTION } from './lib/events'

describe('presentation mode', () => {
  it('starts with F11 or from a button, and ends with F11 or Escape', () => {
    const { result } = renderHook(usePresentation)
    fireEvent.keyDown(window, { key: 'F11' })
    expect(result.current[0]).toBe(true)
    fireEvent.keyDown(window, { key: 'F11' })
    expect(result.current[0]).toBe(false)
    act(() => void window.dispatchEvent(new Event(PRESENT)))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(result.current[0]).toBe(false)
  })

  it('leaves Escape to an open dialog, and ends when the protection is about to be switched', () => {
    const { result } = renderHook(usePresentation)
    act(() => void window.dispatchEvent(new Event(PRESENT)))
    const handled = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })
    handled.preventDefault()
    act(() => void window.dispatchEvent(handled))
    expect(result.current[0]).toBe(true)
    act(() => void window.dispatchEvent(new Event(TOGGLE_PROTECTION)))
    expect(result.current[0]).toBe(false)
  })
})
