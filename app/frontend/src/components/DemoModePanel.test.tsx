import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import '../i18n'
import { type DemoStatus, resetTokenCache } from '../lib/api'
import { DemoModeBanner, DemoModePanel } from './DemoModePanel'

const off: DemoStatus = { allowed: true, active: false, until_utc: null, reason: null, started_utc: null }
const on: DemoStatus = { ...off, active: true, until_utc: '2026-12-07T23:30:00.000Z', reason: 'Lucrarea de laborator 3' }

describe('DemoModePanel', () => {
  beforeEach(() => resetTokenCache())

  it('needs a reason, then switches protection off and back on', async () => {
    let state = off
    const puts: unknown[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body)) as { active: boolean }
        puts.push(body)
        state = body.active ? on : off
      }
      return new Response(JSON.stringify(state), { headers: { 'Content-Type': 'application/json' } })
    })
    render(<DemoModePanel />)
    const start = await screen.findByRole('button', { name: 'Dezactivează protecția' })
    expect(start).toBeDisabled()
    fireEvent.change(screen.getByLabelText(/Motivul/), { target: { value: 'Lucrarea de laborator 3' } })
    fireEvent.click(start)
    expect(await screen.findByText(/Protecția agenților e OFF/)).toBeInTheDocument()
    expect(puts[0]).toEqual({ active: true, minutes: 15, reason: 'Lucrarea de laborator 3' })

    fireEvent.click(screen.getByRole('button', { name: 'Reactivează protecția acum' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Dezactivează protecția' })).toBeInTheDocument())
    expect(puts[1]).toMatchObject({ active: false })
  })

  it('is hidden when the installation does not allow it; the banner shows while it is on', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () => new Response(JSON.stringify({ ...off, allowed: false }), { headers: { 'Content-Type': 'application/json' } }),
    )
    const { container } = render(<DemoModePanel />)
    await waitFor(() => expect(container).toBeEmptyDOMElement())

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () => new Response(JSON.stringify(on), { headers: { 'Content-Type': 'application/json' } }),
    )
    render(<DemoModeBanner />)
    expect(await screen.findByText(/Mod demonstrativ activ/)).toBeInTheDocument()
  })
})
