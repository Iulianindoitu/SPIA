import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import '../i18n'
import { type OnboardingState, resetTokenCache } from '../lib/api'
import { Onboarding } from './Onboarding'

const initial: OnboardingState = {
  done: false,
  chat_model: 'gemma4:12b-it-qat',
  profile: 'balanced',
  profiles: ['permissive', 'balanced', 'strict'],
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const sse = (events: [string, unknown][]) =>
  new Response(events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(''), {
    headers: { 'Content-Type': 'text/event-stream' },
  })

function mockServer(online: boolean, installed: string[]) {
  const posted: Record<string, unknown> = {}
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    if (init?.method === 'POST') posted[url.replace('/api/v1', '')] = JSON.parse(String(init.body ?? 'null'))
    if (url.endsWith('/models/providers'))
      return json([
        { provider: 'ollama', url: 'x', state: online ? 'online' : 'unreachable', version: '0.40', message_key: null, latency_ms: 1 },
      ])
    if (url.endsWith('/models'))
      return json({ status: {}, models: installed.map((name) => ({ name, size_bytes: 500_000_000, modified_at: null })) })
    if (url.endsWith('/models/pull')) {
      installed.push('gemma4:12b-it-qat')
      return sse([
        ['progress', { status: 'pulling manifest', completed: null, total: null }],
        ['progress', { status: 'pulling abc', completed: 50, total: 100 }],
        ['done', { model: 'gemma4:12b-it-qat' }],
      ])
    }
    if (url.endsWith('/policies'))
      return json({
        rules: 36,
        profiles: [{ name: 'strict', ok: true, thresholds: { untrusted: { warn: 0.25, block: 0.5 } }, tool_decisions: {} }],
      })
    if (url.endsWith('/onboarding/complete')) return json({ ...initial, done: true })
    return json({}, 404)
  })
  return posted
}

describe('Onboarding', () => {
  beforeEach(() => resetTokenCache())

  it('walks the three steps and saves the chosen model and profile', async () => {
    const posted = mockServer(true, ['qwen3:0.6b'])
    const onDone = vi.fn()
    render(<Onboarding initial={initial} onDone={onDone} />)

    expect(screen.getByText(/reguli: tipare/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Continuă' }))
    expect(await screen.findByText(/Ollama e pornit/)).toBeInTheDocument()
    // the recommended model is not installed: a warning and a download button
    expect(await screen.findByText(/nu e instalat încă/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: /qwen3:0.6b/ }))
    expect(screen.queryByText(/nu e instalat încă/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Continuă' }))

    fireEvent.click(screen.getByRole('radio', { name: /Strictă/ }))
    expect(await screen.findByText(/avertizare de la 0,25, blocare de la 0,50/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Începe' }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(posted['/onboarding/complete']).toEqual({ chat_model: 'qwen3:0.6b', profile: 'strict' })
  })

  it('downloads the recommended model with progress', async () => {
    const posted = mockServer(true, [])
    render(<Onboarding initial={initial} onDone={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Continuă' }))
    await screen.findByText(/Ollama e pornit/)
    fireEvent.click(screen.getAllByRole('button', { name: /Descarcă/ })[0]!)

    expect(await screen.findByText(/gemma4:12b-it-qat a fost descărcat/)).toBeInTheDocument()
    expect(posted['/models/pull']).toEqual({ model: 'gemma4:12b-it-qat' })
    await waitFor(() => expect(screen.queryByText(/nu e instalat încă/)).not.toBeInTheDocument())
  })

  it('explains how to install Ollama when it is missing', async () => {
    mockServer(false, [])
    render(<Onboarding initial={initial} onDone={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Continuă' }))
    expect(await screen.findByText('Ollama nu răspunde.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /ollama.com\/download/ })).toBeInTheDocument()
  })

  it('skip keeps the defaults', async () => {
    const posted = mockServer(true, ['gemma4:12b-it-qat'])
    const onDone = vi.fn()
    render(<Onboarding initial={initial} onDone={onDone} />)
    fireEvent.click(screen.getByRole('button', { name: 'Sari peste' }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(posted['/onboarding/complete']).toEqual({ chat_model: 'gemma4:12b-it-qat', profile: 'balanced' })
  })
})
