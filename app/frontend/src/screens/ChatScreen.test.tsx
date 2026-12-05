import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import '../i18n'
import { resetTokenCache } from '../lib/api'
import { ChatScreen } from './ChatScreen'

const conv = {
  id: 'c1',
  title: '',
  model: 'qwen3:0.6b',
  created_utc: '2026-12-05T12:00:00.000Z',
  updated_utc: '2026-12-05T12:00:00.000Z',
  message_count: 0,
}

const msg = (id: string, role: 'user' | 'assistant', content: string, status = 'complete') => ({
  id,
  conversation_id: 'c1',
  seq: role === 'user' ? 1 : 2,
  role,
  content,
  status,
  model: null,
  created_utc: '2026-12-05T12:00:00.000Z',
  tokens_in: null,
  tokens_out: status === 'complete' && role === 'assistant' ? 3 : null,
  duration_ms: status === 'complete' && role === 'assistant' ? 1200 : null,
  error_key: null,
})

function sseBody(events: [string, unknown][]): ReadableStream<Uint8Array> {
  const text = events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join('')
  const bytes = new TextEncoder().encode(text)
  return new ReadableStream({
    start(controller) {
      // deliver in two arbitrary pieces to exercise the parser
      controller.enqueue(bytes.slice(0, 40))
      controller.enqueue(bytes.slice(40))
      controller.close()
    },
  })
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('ChatScreen', () => {
  beforeEach(() => resetTokenCache())

  it('creates a conversation and shows the streamed answer', async () => {
    let conversations: unknown[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      if (url.endsWith('/chat/conversations') && method === 'GET') return json(conversations)
      if (url.endsWith('/models'))
        return json({
          status: {},
          models: [{ name: 'qwen3:0.6b', size_bytes: 1, modified_at: null }],
        })
      if (url.endsWith('/chat/conversations') && method === 'POST') {
        conversations = [{ ...conv, title: 'Salut' }]
        return json(conv, 201)
      }
      if (url.endsWith('/chat/conversations/c1/messages')) {
        return new Response(
          sseBody([
            ['user_message', { message: msg('u1', 'user', 'Salut') }],
            ['assistant', { message: msg('a1', 'assistant', '', 'streaming') }],
            ['token', { delta: 'Bună ' }],
            ['token', { delta: '**ziua**' }],
            ['done', { message: msg('a1', 'assistant', 'Bună **ziua**') }],
          ]),
          { headers: { 'Content-Type': 'text/event-stream' } },
        )
      }
      return json({ conversation: conv, messages: [] })
    })

    render(<ChatScreen />)
    const box = await screen.findByLabelText(/Scrie un mesaj/)
    // wait until the installed model is selected
    await screen.findByRole('option', { name: 'qwen3:0.6b' })
    fireEvent.change(box, { target: { value: 'Salut' } })
    fireEvent.keyDown(box, { key: 'Enter' })

    expect(await screen.findByText('ziua')).toBeInTheDocument() // Markdown rendered
    expect(screen.getAllByText('Salut').length).toBeGreaterThan(0)
    expect(await screen.findByText(/3 tokeni · 1.2 s/)).toBeInTheDocument()
  })
})
