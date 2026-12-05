import { describe, expect, it } from 'vitest'

import { SseParser } from './sse'

describe('SseParser', () => {
  it('parses events split across arbitrary chunks', () => {
    const p = new SseParser()
    expect(p.feed('event: tok')).toEqual([])
    expect(p.feed('en\ndata: {"delta":"a"}\n')).toEqual([])
    expect(p.feed('\nevent: done\ndata: {}\n\n')).toEqual([
      { event: 'token', data: '{"delta":"a"}' },
      { event: 'done', data: '{}' },
    ])
  })

  it('handles CRLF, comments, multi-line data and default event name', () => {
    const p = new SseParser()
    expect(p.feed(': keep-alive\r\ndata: one\r\ndata: two\r\n\r\n')).toEqual([
      { event: 'message', data: 'one\ntwo' },
    ])
  })

  it('keeps unicode intact', () => {
    const p = new SseParser()
    expect(p.feed('event: token\ndata: {"delta":"ăîșțâ"}\n\n')[0]?.data).toBe('{"delta":"ăîșțâ"}')
  })
})
