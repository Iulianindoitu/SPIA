import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { toFilter } from '../components/audit/filter'
import '../i18n'
import { resetTokenCache } from '../lib/api'
import { SettingsScreen } from './SettingsScreen'

const json = (b: unknown) => new Response(JSON.stringify(b), { headers: { 'Content-Type': 'application/json' } })
const event = (seq: number, more = {}) => ({
  seq, run_id: null, run_seq: 1, stage: 'S1', type: 'stage', ts_utc: '2026-12-07T00:00:00Z', duration_us: 100,
  payload: { findings: 0 }, hash: 'ab'.repeat(32), ...more,
})
const SIGNED = { state: 'valid', checkpoints: 1, signed_through_seq: 9, unsigned_events: 0, first_bad_seq: null, reason: null }

describe('settings', () => {
  beforeEach(() => {
    resetTokenCache()
    localStorage.clear()
    window.location.hash = '#/settings'
    // jsdom has no layout: give the scrolling list a height
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(360)
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(900)
  })
  afterEach(() => {
    vi.restoreAllMocks()
    window.location.hash = ''
  })

  it('has sections moved through with the arrows, kept in the address', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (u) =>
      String(u).endsWith('/info') ? json({ name: 'SPIA', version: '9.9' }) : new Response('{}', { status: 500 }),
    )
    render(<SettingsScreen />)
    const first = screen.getByRole('tab', { name: 'General' })
    fireEvent.keyDown(first, { key: 'End' })
    expect(await screen.findByText('9.9')).toBeInTheDocument()
    expect(window.location.hash).toBe('#/settings/about')
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Despre' }), { key: 'ArrowDown' })
    expect(await screen.findByRole('tab', { name: 'General', selected: true })).toBeInTheDocument()
  })

  it('changes the size of the interface and sends it to the service', async () => {
    const puts: unknown[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_u, init) => {
      if (init?.method === 'PUT') puts.push(JSON.parse(String(init.body)))
      return new Response('{}', { status: 500 })
    })
    render(<SettingsScreen />)
    fireEvent.click(screen.getByRole('radio', { name: '125 %' }))
    expect(screen.getByRole('radio', { name: '125 %' })).toBeChecked()
    await waitFor(() => expect(puts).toEqual([{ zoom: '125' }]))
  })

  it('shows where the log was changed', async () => {
    window.location.hash = '#/settings/integrity'
    const urls: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      urls.push(url)
      if (url.endsWith('/audit/verify')) return json({ ok: false, checked: 4, first_bad_seq: 5, reason: 'hash_mismatch', signatures: SIGNED })
      return json([7, 6, 5, 4, 3].map((s) => event(s)))
    })
    render(<SettingsScreen />)
    fireEvent.click(screen.getByRole('button', { name: 'Verifică lanțul' }))
    expect(await screen.findByText('Jurnalul a fost modificat')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Arată evenimentul #5/ }))
    const bad = (await screen.findByLabelText('Aici nu se mai potrivește')).closest('button')!
    expect(bad).toHaveTextContent('#5')
    expect(urls.at(-1)).toContain('before_seq=8&limit=5')
  })

  it('searches, loads the next page while scrolling, and opens an event', async () => {
    window.location.hash = '#/settings/audit'
    const urls: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.endsWith('/audit/rules')) return json(['r-1'])
      if (url.endsWith('/audit/storage')) return json({ events: 1000, approx_bytes: 1, retention_days: 30, warn: false })
      if (url.includes('/runs/')) return new Response('{}', { status: 404 })
      if (!url.includes('/audit/events')) return json({})
      urls.push(url)
      if (/[?&]q=/.test(url)) return json([event(3, { run_id: 'gone' })])
      const before = Number(new URL(url, 'http://x').searchParams.get('before_seq') ?? 1001)
      return json(Array.from({ length: 300 }, (_, i) => event(before - 1 - i)))
    })
    render(<SettingsScreen />)
    expect(await screen.findByText(/primele 300 evenimente/)).toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByRole('row').length).toBeGreaterThan(5))
    expect(screen.getAllByRole('row').length).toBeLessThan(60) // only what is visible
    const box = document.querySelector('[data-events]')!
    box.scrollTop = 300 * 36 - 360
    fireEvent.scroll(box)
    expect(await screen.findByText(/primele 600 evenimente/)).toBeInTheDocument()
    expect(urls[1]).toContain('before_seq=701')
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: ' parola ' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Deschide evenimentul 3' }))
    const drawer = screen.getByRole('dialog', { name: 'Evenimentul #3' })
    expect(await within(drawer).findByText(/nu mai există \(retenție\)/)).toBeInTheDocument()
    expect(urls.at(-1)).toContain('q=parola')
  })

  it('turns days into a whole local interval', () => {
    const f = toFilter({ period: 'custom', from: '2026-12-01', to: '2026-12-02', filter: { stage: 'S1' } })
    expect(Date.parse(f.until!) - Date.parse(f.since!)).toBe(2 * 24 * 3600_000 - 1)
    expect(f.stage).toBe('S1')
  })
})
