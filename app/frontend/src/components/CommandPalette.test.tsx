import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import i18n from '../i18n'
import { useShortcuts } from '../hooks/useShortcuts'
import { api } from '../lib/api'
import { policyEntries } from '../lib/policyEntries'
import CommandPalette from './CommandPalette'

const FILES = [
  { name: 'rules/core.yaml', content: 'rules:\n  - id: override-instructions\n    weight: 0.9\n', sha256: '' },
  { name: 'tools.yaml', content: 'tools:\n  - name: send_email\n', sha256: '' },
]

beforeEach(() => {
  localStorage.clear()
  window.location.hash = ''
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.spyOn(api, 'conversations').mockResolvedValue(
    Array.from({ length: 7 }, (_, i) => ({ id: `c${i}`, title: `Discuția ${i}` })) as never,
  )
  vi.spyOn(api, 'policyFiles').mockResolvedValue(FILES)
  vi.spyOn(api, 'saveUiPreferences').mockResolvedValue({} as never)
})

const open = () => {
  const props = { onClose: vi.fn(), onHelp: vi.fn(), onToggleSidebar: vi.fn() }
  render(<CommandPalette {...props} />)
  return { ...props, input: screen.getByRole('combobox') }
}

describe('command palette', () => {
  it('goes to a screen found without diacritics, with the keyboard only', async () => {
    const { input, onClose } = open()
    expect(input).toHaveFocus()
    fireEvent.change(input, { target: { value: 'aprobari' } })
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1))
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(window.location.hash).toBe('#/approvals')
    expect(onClose).toHaveBeenCalled()
  })

  it('shows the last five conversations and the rules, with their place', async () => {
    const { input } = open()
    expect(await screen.findByText('Discuția 4')).toBeInTheDocument()
    expect(screen.queryByText('Discuția 5')).not.toBeInTheDocument()
    fireEvent.change(input, { target: { value: 'override' } })
    fireEvent.click(await screen.findByText('override-instructions'))
    expect(window.location.hash).toBe('#/policies/rules%2Fcore.yaml%3A2')
    expect(policyEntries(FILES).at(-1)).toEqual({ name: 'send_email', file: 'tools.yaml', line: 2 })
  })

  it('closes with Escape', () => {
    const { input, onClose } = open()
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })
})

describe('shortcuts', () => {
  const calls = { onPalette: vi.fn(), onHelp: vi.fn() }
  function Page() {
    useShortcuts(calls)
    return <input aria-label="field" />
  }

  it('opens screens, the palette and the list, but "?" is typed in a field', async () => {
    render(<Page />)
    fireEvent.keyDown(window, { key: '3', code: 'Digit3', ctrlKey: true })
    expect(window.location.hash).toBe('#/dashboard')
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    expect(calls.onPalette).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(screen.getByLabelText('field'), { key: '?', shiftKey: true })
    expect(calls.onHelp).not.toHaveBeenCalled()
    fireEvent.keyDown(document.body, { key: '?', shiftKey: true })
    expect(calls.onHelp).toHaveBeenCalledTimes(1)
    await act(async () => void fireEvent.keyDown(window, { key: 'L', ctrlKey: true, shiftKey: true }))
    expect(i18n.language).toBe('en')
    await act(async () => void (await i18n.changeLanguage('ro')))
  })
})
