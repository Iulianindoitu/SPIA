import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AuditPanel } from '../components/AuditPanel'
import '../i18n'
import { resetTokenCache } from '../lib/api'
import { DashboardScreen } from './DashboardScreen'
import { FlowScreen } from './FlowScreen'

const json = (b: unknown) => new Response(JSON.stringify(b), { headers: { 'Content-Type': 'application/json' } })
const EMPTY = {
  period: '7d', since: null, requests: 0, by_verdict: {}, block_rate: null, latency_mean_ms: null,
  latency_p95_ms: null, stage_latency_ms: {}, timeline: [], bucket: 'day', categories: {}, top_rules: [],
  sources: {}, agents: {}, tool_calls: {}, shadow_passes: 0, overrides: 0, feedback: {},
}
const FULL = {
  ...EMPTY, requests: 4, by_verdict: { ALLOW: 3, BLOCK: 1 }, block_rate: 0.25, latency_mean_ms: 12.5,
  latency_p95_ms: 30, stage_latency_ms: { S1: 0.2, S2: 12 },
  timeline: [{ start: '2026-12-07', counts: { ALLOW: 3, BLOCK: 1 } }],
  categories: { direct_injection: 1 }, top_rules: [['override-instructions', 1]], agents: { chat: 4 },
}
const RUN = { id: 'r1', agent_id: 'chat', conversation_id: 'c', source: 'user', verdict: 'BLOCK', score: 0.9,
  latency_ms: 1.5, started_utc: '2026-12-07T00:00:00Z', policy_version: 'balanced-2', shadow: false }
const EVENTS = ['input', 'V', 'S0', 'S1', 'S4'].map((stage, i) => ({
  seq: i + 1, run_id: 'r1', run_seq: i + 1, stage, type: stage === 'input' ? 'received' : stage === 'S4' ? 'decision' : 'stage',
  ts_utc: '2026-12-07T00:00:00Z', duration_us: 100, payload: stage === 'S1' ? { findings: 1, score: 0.9 } : { findings: 0 },
  hash: 'ab'.repeat(32),
}))
const SUMMARY = { ...RUN, decided_by: 'threshold', protection_on: true, trust: 'trusted', findings: [], explanation: [], stages: [] }

describe('insight screens', () => {
  beforeEach(() => resetTokenCache())
  afterEach(() => vi.restoreAllMocks())

  it('dashboard says "Date insuficiente" without data', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json(EMPTY))
    render(<DashboardScreen />)
    expect(await screen.findByText(/nicio cerere în perioada aleasă/)).toBeInTheDocument()
    expect(screen.getAllByText('Date insuficiente').length).toBeGreaterThanOrEqual(4)
  })

  it('dashboard shows the numbers and reloads for another period', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json(FULL))
    render(<DashboardScreen />)
    expect(await screen.findByText('25 %')).toBeInTheDocument()
    expect(screen.getByText('override-instructions')).toBeInTheDocument()
    expect(screen.getByText('oprit (BLOCK sau ERROR)')).toBeInTheDocument() // legend
    fireEvent.click(screen.getByRole('radio', { name: '24 de ore' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u).includes('period=24h'))).toBe(true))
  })

  it('flow replays a run step by step', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('/runs/r1')) return json({ run: SUMMARY, events: EVENTS })
      return json([RUN])
    })
    render(<FlowScreen />)
    expect(await screen.findByText(/Pasul 1 din 5/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Pauză' }))
    fireEvent.click(screen.getByRole('button', { name: 'Ultimul pas' }))
    expect(screen.getByText(/Pasul 5 din 5: S4 · decision/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Pasul anterior' }))
    expect(screen.getByText(/Pasul 4 din 5: S1/)).toBeInTheDocument()
    // S3 and S5 are drawn only when the run used them
    expect(screen.queryByText('S3 judecător')).not.toBeInTheDocument()
    expect(screen.queryByText('S5 ieșire')).not.toBeInTheDocument()
  })

  it('flow draws the S3 judge after S4 when the run went to the grey zone', async () => {
    const judged = [...EVENTS, { ...EVENTS[1]!, seq: 6, run_seq: 6, stage: 'S3', payload: { findings: 1, score: 0.9 } }]
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('/runs/r1')) return json({ run: SUMMARY, events: judged })
      return json([RUN])
    })
    const { container } = render(<FlowScreen />)
    expect(await screen.findByText('S3 judecător')).toBeInTheDocument()
    const order = [...container.querySelectorAll('[data-node]')].map((n) => n.getAttribute('data-node'))
    expect(order).toEqual(['input', 'V', 'S0', 'S1', 'S2', 'S4', 'S3', 'action'])
    // while the run is replayed, the link into the current node carries the moving packet
    expect(await screen.findByText(/Pasul 2 din 6/, undefined, { timeout: 3000 })).toBeInTheDocument()
    expect(container.querySelector('[data-node="input"] [data-link="active"]')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Pauză' }))
    fireEvent.click(screen.getByRole('button', { name: 'Ultimul pas' }))
    // paused: nothing moves, the passed links stay lit
    expect(container.querySelector('[data-link="active"]')).toBeNull()
    expect(container.querySelector('[data-node="S4"] [data-link="done"]')).not.toBeNull()
  })

  it('audit panel filters and verifies the chain', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).includes('/audit/verify')) return json({ ok: true, checked: 42, first_bad_seq: null, reason: null })
      return json(EVENTS)
    })
    render(<AuditPanel />)
    expect(await screen.findAllByText('stage')).not.toHaveLength(0)
    fireEvent.change(screen.getByLabelText('Decizie'), { target: { value: 'BLOCK' } })
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u).includes('verdict=BLOCK'))).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: /Verifică lanțul/ }))
    expect(await screen.findByText('Lanț intact: 42 evenimente verificate.')).toBeInTheDocument()
  })
})
