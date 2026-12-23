import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import '../../i18n'
import { api, type AuditEvent } from '../../lib/api'
import { EventDrawer } from './EventDrawer'

const event = (patch: Partial<AuditEvent>) =>
  ({ seq: 7, run_id: 'x1', stage: 'S4', type: 'decision', ts_utc: '2026-12-23T10:00:00Z', duration_us: null, payload: {}, hash: 'ab', ...patch }) as AuditEvent

describe('EventDrawer', () => {
  afterEach(() => vi.restoreAllMocks())

  it('does not ask for the run of a tool call, and does not claim it was deleted', () => {
    const run = vi.spyOn(api, 'run')
    render(<EventDrawer event={event({ stage: 'TG', type: 'tool_call' })} onClose={() => {}} />)
    expect(run).not.toHaveBeenCalled()
    expect(screen.getByText(/nu ține de un mesaj analizat/)).toBeInTheDocument()
    expect(screen.queryByText(/retenție/)).not.toBeInTheDocument()
  })

  it('says that the run of a message is gone when retention deleted it', async () => {
    vi.spyOn(api, 'run').mockRejectedValue(new Error('404'))
    render(<EventDrawer event={event({})} onClose={() => {}} />)
    expect(await screen.findByText(/retenție/)).toBeInTheDocument()
  })
})
