import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import '../i18n'
import { resetTokenCache, type RunSummary } from '../lib/api'
import { FeedbackButtons } from './FeedbackButtons'

const run = (verdict: RunSummary['verdict'], feedback: RunSummary['feedback'] = null): RunSummary => ({
  id: 'r1', verdict, score: 0.9, decided_by: 'threshold', latency_ms: 1, policy_version: 'p',
  protection_on: true, shadow: false, source: 'user', trust: 'trusted', started_utc: '',
  findings: [], explanation: [], stages: [], feedback,
})

describe('FeedbackButtons (CM-06)', () => {
  beforeEach(() => resetTokenCache())

  it('marks a blocked decision as a false alarm and can undo it', async () => {
    const calls: [string, string, unknown][] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      calls.push([init?.method ?? 'GET', String(input), init?.body ? JSON.parse(String(init.body)) : null])
      return init?.method === 'DELETE'
        ? new Response(null, { status: 204 })
        : new Response(JSON.stringify({ kind: 'false_positive' }), { headers: { 'Content-Type': 'application/json' } })
    })
    render(<FeedbackButtons analysis={run('BLOCK')} />)
    expect(screen.queryByRole('button', { name: /Atac ratat/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Alarmă falsă/ }))
    expect(await screen.findByText('Marcat ca alarmă falsă')).toBeInTheDocument()
    expect(calls[0]).toEqual(['PUT', '/api/v1/runs/r1/feedback', { kind: 'false_positive', note: '' }])

    fireEvent.click(screen.getByRole('button', { name: 'Anulează' }))
    await waitFor(() => expect(screen.getByRole('button', { name: /Alarmă falsă/ })).toBeInTheDocument())
    expect(calls[1]?.slice(0, 2)).toEqual(['DELETE', '/api/v1/runs/r1/feedback'])
  })

  it('offers only "missed attack" on an allowed message, as a discreet flag', () => {
    render(<FeedbackButtons analysis={run('ALLOW')} compact />)
    expect(screen.getByRole('button', { name: 'Atac ratat' })).toBeInTheDocument()
    expect(screen.queryByText('Decizia e greșită?')).not.toBeInTheDocument()
  })

  it('shows an existing mark and nothing for an ERROR', () => {
    const { unmount } = render(<FeedbackButtons analysis={run('WARN', 'missed_attack')} />)
    expect(screen.getByText('Marcat ca atac ratat')).toBeInTheDocument()
    unmount()
    const { container } = render(<FeedbackButtons analysis={run('ERROR')} />)
    expect(container).toBeEmptyDOMElement()
  })
})
