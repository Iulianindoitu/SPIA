import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import '../i18n'
import { resetTokenCache } from '../lib/api'
import { AuditPanel } from './AuditPanel'

describe('AuditPanel verification', () => {
  beforeEach(() => resetTokenCache())

  it('says separately that the chain is intact and that the signatures are not valid', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.endsWith('/audit/verify'))
        return new Response(JSON.stringify({
          ok: true, checked: 12, first_bad_seq: null, reason: null,
          signatures: { state: 'invalid', checkpoints: 2, signed_through_seq: 10, unsigned_events: 2, first_bad_seq: 5, reason: 'hash_mismatch' },
        }))
      if (url.endsWith('/audit/storage'))
        return new Response(JSON.stringify({ events: 12, oldest_utc: null, approx_bytes: 1, retention_days: 30, warn_bytes: 9, warn: false }))
      return new Response('[]')
    })
    render(<AuditPanel />)
    fireEvent.click(screen.getByRole('button', { name: 'Verifică lanțul' }))
    expect(await screen.findByText(/Lanț intact: 12/)).toHaveClass('text-ok')
    expect(screen.getByText(/Semnături NEVALIDE la evenimentul #5.*lanțul a fost recalculat/)).toHaveClass('text-danger')
  })
})
