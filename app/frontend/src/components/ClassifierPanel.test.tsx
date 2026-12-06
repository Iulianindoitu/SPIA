import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '../i18n'
import { resetTokenCache } from '../lib/api'
import { ClassifierPanel } from './ClassifierPanel'

const STATUS = {
  state: 'not_installed',
  model: 'hl-pig-small-v2.7.1-q',
  repo: 'Horizon-Labs/prompt-injection-guard-small',
  revision: 'b8913c48ad49cc55f5bd021410ea9af57583d937',
  license: 'Apache-2.0',
  size_bytes: 302_799_360,
  threads: 12,
  load_ms: null,
  error: null,
}

function sse(events: [string, unknown][]) {
  const bytes = new TextEncoder().encode(
    events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(''),
  )
  return new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(bytes)
      c.close()
    },
  })
}

describe('ClassifierPanel', () => {
  beforeEach(() => resetTokenCache())
  afterEach(() => vi.restoreAllMocks())

  it('downloads the model and shows it active', async () => {
    let installed = false
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.endsWith('/classifier/install') && init?.method === 'POST') {
        installed = true
        return new Response(
          sse([
            ['progress', { done: 100, total: 300 }],
            ['done', { ...STATUS, state: 'ready', load_ms: 2400 }],
          ]),
          { headers: { 'Content-Type': 'text/event-stream' } },
        )
      }
      return new Response(JSON.stringify({ ...STATUS, state: installed ? 'ready' : STATUS.state }), {
        headers: { 'Content-Type': 'application/json' },
      })
    })
    render(<ClassifierPanel />)
    expect(await screen.findByText(/neinstalat/)).toBeInTheDocument()
    expect(screen.getByText(/Apache-2.0/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Descarcă și activează/ }))
    expect(await screen.findByText('activ')).toBeInTheDocument()
    expect(screen.getByText(/12 fire/)).toBeInTheDocument()
  })
})
