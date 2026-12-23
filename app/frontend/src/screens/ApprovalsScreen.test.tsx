import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '../i18n'
import { resetTokenCache } from '../lib/api'
import { ApprovalsScreen } from './ApprovalsScreen'

const CALL = {
  id: 'c1',
  agent_id: 'demo-agent',
  tool: 'send_email',
  risk: 'external',
  taint: 'untrusted',
  verdict: 'REVIEW',
  state: 'pending',
  allowed: false,
  args: { to: ['sef@firma.example'], subject: 'Vremea', body: 'Mâine: 3°C' },
  context_ids: ['x'],
  reasons: ['tool.risk.external.untrusted'],
  schema_errors: [],
  findings: [],
  policy_version: 'balanced-2',
  latency_ms: 1.2,
  created_utc: '2026-12-07T00:00:00.000Z',
  expires_utc: '2026-12-07T00:05:00.000Z',
  decided_utc: null,
  decided_by: null,
  comment: null,
}

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } })

describe('ApprovalsScreen', () => {
  beforeEach(() => resetTokenCache())
  afterEach(() => vi.restoreAllMocks())

  it('shows the explanation and approves in one click', async () => {
    let decided = false
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.endsWith('/approvals/c1/decision') && init?.method === 'POST') {
        decided = true
        return json({ ...CALL, state: 'approved', allowed: true, decided_by: 'admin' })
      }
      if (url.endsWith('/approvals')) return json(decided ? [] : [CALL])
      if (url.includes('/tool-calls'))
        return json(decided ? [{ ...CALL, state: 'approved', decided_utc: CALL.created_utc, decided_by: 'admin' }] : [])
      return json([])
    })
    render(<ApprovalsScreen />)
    expect(await screen.findByText('send_email')).toBeInTheDocument()
    expect(screen.getByText(/comunicare externă” cu un context cu conținut extern/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Comentariu (opțional)'), { target: { value: 'ok' } })
    fireEvent.click(screen.getByRole('button', { name: /Aprobă/ }))
    await waitFor(() => expect(screen.getByText('Nicio acțiune nu așteaptă aprobarea.')).toBeInTheDocument())
    const post = fetchMock.mock.calls.find(([, i]) => i?.method === 'POST')
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ approve: true, comment: 'ok' })
  })

  it('explains a decision that came too late', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (init?.method === 'POST') return json({ detail: 'tool_call.not_pending' }, 409)
      if (url.endsWith('/approvals')) return json([CALL])
      return json([])
    })
    render(<ApprovalsScreen />)
    fireEvent.click(await screen.findByRole('button', { name: /Respinge/ }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Respinge' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('deja decis')
  })

  it('rejects only after the confirmation', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
      json(String(input).endsWith('/approvals') ? [CALL] : []),
    )
    render(<ApprovalsScreen />)
    fireEvent.click(await screen.findByRole('button', { name: /Respinge/ }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Anulează' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([, i]) => i?.method === 'POST')).toBe(false)
  })

  it('approves the selected calls together, one request each', async () => {
    const posts: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (init?.method === 'POST') {
        posts.push(url)
        return json(CALL)
      }
      return json(url.endsWith('/approvals') ? ['c1', 'c2', 'c3'].map((id) => ({ ...CALL, id })) : [])
    })
    render(<ApprovalsScreen />)
    const boxes = await screen.findAllByRole('checkbox')
    fireEvent.click(boxes[0]!)
    fireEvent.click(boxes[2]!)
    fireEvent.click(screen.getByRole('button', { name: 'Aprobă selectate (2)' }))
    expect(posts).toEqual([]) // asks first
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Aprobă' }))
    await waitFor(() => expect(posts).toHaveLength(2))
    expect(posts.map((u) => u.split('/').at(-2))).toEqual(['c1', 'c3'])
  })

  it('keeps the other calls selected when one is decided by itself', async () => {
    let gone = false
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (init?.method === 'POST') gone = true
      const ids = gone ? ['c2', 'c3'] : ['c1', 'c2', 'c3']
      return json(init?.method === 'POST' ? CALL : String(input).endsWith('/approvals') ? ids.map((id) => ({ ...CALL, id })) : [])
    })
    render(<ApprovalsScreen />)
    const boxes = await screen.findAllByRole('checkbox')
    fireEvent.click(boxes[1]!)
    fireEvent.click(screen.getAllByRole('button', { name: 'Aprobă' })[0]!)
    await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(2))
    expect(screen.getAllByRole('checkbox')[0]).toBeChecked()
  })

  it('keeps the decided calls in their own tab', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
      json(
        String(input).endsWith('/approvals')
          ? []
          : [{ ...CALL, state: 'rejected', decided_utc: CALL.created_utc, decided_by: 'admin', comment: 'nu' }],
      ),
    )
    render(<ApprovalsScreen />)
    fireEvent.click(await screen.findByRole('tab', { name: 'Decizii recente' }))
    expect(await screen.findByText(/respins · de administrator/)).toHaveTextContent('„nu”')
  })
})
