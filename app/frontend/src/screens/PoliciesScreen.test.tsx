import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '../i18n'
import { resetTokenCache } from '../lib/api'
import { PoliciesScreen } from './PoliciesScreen'

const table = { clean: 'ALLOW', untrusted: 'REVIEW', suspicious: 'BLOCK' }
const POLICY = {
  active: 'balanced',
  version: 'balanced-2',
  profiles: [
    { name: 'permissive', version: 'permissive-2', ok: true, error: null },
    { name: 'balanced', version: 'balanced-2', ok: true, error: null },
    { name: 'strict', version: 'strict-2', ok: true, error: null },
  ],
  thresholds: { trusted: { warn: 0.55, block: 0.8 }, untrusted: { warn: 0.4, block: 0.7 } },
  detector_weights: { rules: 1, classifier: 1 },
  rules: 8,
  tools: [
    {
      name: 'send_email',
      risk: 'external',
      description: 'Send an e-mail.',
      require_approval: false,
      args: {
        to: { type: 'array', required: true, enum: null, pattern: null, format: 'email', max_length: 10, minimum: null, maximum: null, items: 'string', allowed_domains: [] },
      },
    },
  ],
  tool_decisions: { read: table, write: table, external: table },
  approval_timeout_s: 300,
  s2_active: true,
}
const AGENT = {
  id: 'demo-agent', created_utc: '2026-12-07T00:00:00Z', last_seen_utc: '2026-12-07T00:00:00Z',
  killed: false, killed_utc: null, kill_reason: null, calls: 5, blocked: 2, pending: 1,
}
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } })

describe('PoliciesScreen', () => {
  beforeEach(() => resetTokenCache())
  afterEach(() => vi.restoreAllMocks())

  it('shows tools, decisions and stops an agent', async () => {
    let killed = false
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.endsWith('/agents/demo-agent/kill')) {
        killed = true
        return json({ ...AGENT, killed: true })
      }
      if (url.endsWith('/agents')) return json([{ ...AGENT, killed }])
      if (url.endsWith('/agent-connection')) return json({ url: 'http://127.0.0.1:8765', token: 'SECRET-TOKEN' })
      if (url.endsWith('/policies')) return json(POLICY)
      return json({})
    })
    render(<PoliciesScreen />)
    expect(await screen.findByText('send_email')).toBeInTheDocument()
    expect(screen.getByText('to*: array<string> email ≤10')).toBeInTheDocument()
    expect(screen.queryByText(/SECRET-TOKEN/)).not.toBeInTheDocument() // masked by default
    fireEvent.click(await screen.findByRole('button', { name: /Oprește agentul/ }))
    await waitFor(() => expect(screen.getByRole('button', { name: /Reia/ })).toBeInTheDocument())
    expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith('/agents/demo-agent/kill'))).toBe(true)
  })

  it('explains a cell of the risk x context table', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
      String(input).endsWith('/policies') ? json(POLICY) : json([]),
    )
    render(<PoliciesScreen />)
    await screen.findByText('send_email')
    const cell = document.querySelector('[data-cell="external-untrusted"]')
    expect(cell).toHaveTextContent('REVIEW')
    fireEvent.focus(cell as Element)
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/așteaptă aprobarea.*send_email/)
  })

  it('shows the S3 deep-scan sources when the judge is on', async () => {
    const deep = { ...POLICY, s3_enabled: true, s3_sources: ['email', 'document'] }
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
      String(input).endsWith('/policies') ? json(deep) : json([]),
    )
    render(<PoliciesScreen />)
    expect(await screen.findByText(/scanare în profunzime: email, document/)).toBeInTheDocument()
  })

  it('keeps the previous policy when a profile is invalid', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.endsWith('/policies/active') && init?.method === 'PUT')
        return json({ detail: 'strict.yaml:3: thresholds: field required' }, 422)
      if (url.endsWith('/policies')) return json(POLICY)
      return json([])
    })
    render(<PoliciesScreen />)
    const buttons = await screen.findAllByRole('button', { name: 'Activează' })
    fireEvent.click(buttons.at(-1) as HTMLElement)
    expect(await screen.findByRole('alert')).toHaveTextContent('politica anterioară rămâne în vigoare')
  })
})
