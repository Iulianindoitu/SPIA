import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import '../i18n'
import { resetTokenCache } from '../lib/api'
import { ModelsScreen } from './ModelsScreen'

function mockFetch(body: unknown, status = 200) {
  // A fresh Response per call: a body can be read only once, and the S2 panel fetches too.
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  )
}

const online = {
  provider: 'ollama',
  url: 'http://127.0.0.1:11434',
  state: 'online',
  version: '0.40.5',
  message_key: null,
  latency_ms: 3,
}

describe('ModelsScreen', () => {
  beforeEach(() => resetTokenCache())

  it('lists installed models', async () => {
    mockFetch({
      status: online,
      models: [
        {
          name: 'qwen3.6:35b',
          size_bytes: 23_000_000_000,
          modified_at: '2026-12-05T12:00:00Z',
          family: 'qwen3moe',
          parameter_size: '35B',
          quantization: 'Q4_K_M',
        },
      ],
    })
    render(<ModelsScreen />)
    expect(await screen.findByText('qwen3.6:35b')).toBeInTheDocument()
    expect(screen.getByText('Q4_K_M')).toBeInTheDocument()
    expect(screen.getByText('activ')).toBeInTheDocument() // Romanian is the default language
  })

  it('explains what to do when Ollama is down', async () => {
    mockFetch({
      status: { ...online, state: 'unreachable', version: null, latency_ms: null, message_key: 'provider.unreachable' },
      models: [],
    })
    render(<ModelsScreen />)
    expect(await screen.findByText(/Serverul Ollama nu răspunde/)).toBeInTheDocument()
    expect(screen.getByText('indisponibil')).toBeInTheDocument()
  })

  it('shows an alert when the token is rejected', async () => {
    mockFetch({ detail: 'invalid_token' }, 401)
    render(<ModelsScreen />)
    expect(await screen.findByRole('alert')).toHaveTextContent(/Acces refuzat/)
  })
})
