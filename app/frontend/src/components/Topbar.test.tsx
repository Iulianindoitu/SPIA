import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import i18n from '../i18n'
import { useSidebar } from '../hooks/useSidebar'
import { api, type ProtectionStatus } from '../lib/api'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'

const base: ProtectionStatus = {
  level: 'protected', issues: [], profile: 'balanced', policy_version: 'balanced-4', s2_active: true,
  s2_state: 'ready', chat_protected: true, demo_active: false, demo_until_utc: null,
}
const paused: ProtectionStatus = { ...base, level: 'chat_unprotected', chat_protected: false }
const props = { title: 'Flux', collapsed: false, onToggleSidebar: () => {}, theme: 'dark' as const, onToggleTheme: () => {} }

beforeEach(() => {
  localStorage.clear()
  vi.spyOn(api, 'saveUiPreferences').mockImplementation(async () => ({ theme: null, language: null, accent: null, sidebar: null, zoom: null }))
})
afterEach(async () => void (await i18n.changeLanguage('ro')))

describe('Topbar', () => {
  it('pauses the protection only after a confirmation, and resumes it at once', async () => {
    let state = base
    vi.spyOn(api, 'protection').mockImplementation(async () => state)
    const set = vi.spyOn(api, 'setChatProtection').mockImplementation(async (on) => (state = on ? base : paused))
    render(<Topbar {...props} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Protecție: ON' }))
    expect(set).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Anulează' })).toHaveFocus() // Enter must not pause
    fireEvent.click(screen.getByRole('button', { name: 'Pune pe pauză' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Protecție: PAUZĂ' }))
    await screen.findByRole('button', { name: 'Protecție: ON' })
    expect(set.mock.calls).toEqual([[false], [true]])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('never shows ON when the service does not answer or the agents are unprotected', async () => {
    const get = vi.spyOn(api, 'protection').mockRejectedValue(new Error('down'))
    const { unmount } = render(<Topbar {...props} />)
    expect(await screen.findByRole('button', { name: 'Protecție: necunoscută' })).toBeDisabled()
    unmount()
    get.mockResolvedValue({ ...base, level: 'off', demo_active: true })
    render(<Topbar {...props} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Protecție: OPRITĂ' }))
    expect(window.location.hash).toBe('#/policies')
  })

  it('changes the language', () => {
    vi.spyOn(api, 'protection').mockResolvedValue(base)
    render(<Topbar {...props} />)
    fireEvent.click(screen.getByRole('button', { name: 'EN' }))
    expect(screen.getByRole('button', { name: 'Collapse the sidebar' })).toBeInTheDocument()
  })
})

describe('collapsed sidebar', () => {
  function Shell() {
    const { collapsed } = useSidebar()
    return <Sidebar active="chat" provider={null} collapsed={collapsed} pendingApprovals={3} />
  }

  it('Ctrl+B collapses it, the choice is kept, and every item keeps its name', async () => {
    vi.spyOn(api, 'protection').mockResolvedValue(base)
    render(<Shell />)
    expect(screen.getByText('Protecția agenților AI')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'b', ctrlKey: true })
    expect(screen.queryByText('Protecția agenților AI')).not.toBeInTheDocument()
    expect(localStorage.getItem('spia.sidebar')).toBe('collapsed')
    expect(screen.getByRole('link', { name: 'Flux' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ollama: se conectează…' })).toBeInTheDocument()
    expect(screen.getByLabelText('3 apeluri așteaptă aprobarea')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Protecție activă' })).toBeInTheDocument())
  })
})
