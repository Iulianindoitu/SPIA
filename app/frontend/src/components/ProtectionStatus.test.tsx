import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import '../i18n'
import { type ProtectionStatus as Status, resetTokenCache } from '../lib/api'
import { refreshProtection } from '../lib/protection'
import { ProtectionStatus } from './ProtectionStatus'

const PROTECTED: Status = {
  level: 'protected', issues: [], profile: 'balanced', policy_version: 'balanced-4', s2_active: true,
  s2_state: 'ready', chat_protected: true, demo_active: false, demo_until_utc: null,
}

function serve(patch: Partial<Status>) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ ...PROTECTED, ...patch })))
}

describe('ProtectionStatus', () => {
  beforeEach(() => resetTokenCache())

  it.each([
    ['protected', {}, 'Protecție activă'],
    ['reduced', { level: 'reduced', s2_active: false, s2_state: 'not_installed' }, 'Protecție redusă'],
    ['chat_unprotected', { level: 'chat_unprotected', chat_protected: false }, 'Chat neprotejat'],
    ['off', { level: 'off', demo_active: true, chat_protected: false }, 'Protecție oprită'],
  ] as const)('shows the level %s in words', async (level, patch, text) => {
    serve(patch as Partial<Status>)
    render(<ProtectionStatus />)
    const button = await screen.findByRole('button', { name: new RegExp(text) })
    expect(button).toHaveAttribute('data-level', level)
    expect(button.querySelector('.truncate')).toBeNull() // nothing essential is cut
    expect(screen.queryAllByText('Protecție activă')).toHaveLength(level === 'protected' ? 1 : 0)
  })

  it('offers to install S2 only when that can help', async () => {
    serve({ level: 'reduced', s2_active: false, s2_state: 'not_installed' })
    const { unmount } = render(<ProtectionStatus />)
    expect(await screen.findByRole('link', { name: 'Instalează S2' })).toHaveAttribute('href', '#/models')
    unmount()
    serve({ level: 'reduced', s2_active: false, s2_state: 'loading' })
    render(<ProtectionStatus />)
    expect(await screen.findByText('Protecție redusă')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Instalează S2' })).not.toBeInTheDocument()
  })

  it('opens the full details, with every problem and not only the worst', async () => {
    serve({ level: 'off', demo_active: true, chat_protected: false, s2_active: false, s2_state: 'error' })
    render(<ProtectionStatus />)
    fireEvent.click(await screen.findByRole('button', { name: /Protecție oprită/ }))
    const details = screen.getByRole('dialog', { name: 'Starea protecției' })
    expect(details).toHaveTextContent(/Clasificatorul S2: eroare/)
    expect(details).toHaveTextContent(/Chatul: neprotejat/)
    expect(details).toHaveTextContent(/Agenții: neprotejați/)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('never keeps showing "active" when the service stops answering', async () => {
    serve({})
    render(<ProtectionStatus />)
    await screen.findByText('Protecție activă')
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('refused'))
    await act(async () => void (await refreshProtection()))
    await waitFor(() => expect(screen.getByText('Stare necunoscută')).toBeInTheDocument())
    expect(screen.queryByText('Protecție activă')).not.toBeInTheDocument()
  })
})
