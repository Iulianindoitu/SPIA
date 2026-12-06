import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '../i18n'
import { resetTokenCache } from '../lib/api'
import { PolicyEditor } from './PolicyEditor'

const FILES = [{ name: 'tools.yaml', content: 'tools:\n  - name: x\n    risk: read\n', sha256: 'abc' }]
const json = (b: unknown) => new Response(JSON.stringify(b), { headers: { 'Content-Type': 'application/json' } })

describe('PolicyEditor', () => {
  beforeEach(() => resetTokenCache())
  afterEach(() => vi.restoreAllMocks())

  it('shows errors with the line and saves only a validated text', async () => {
    let valid = false
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.includes('/validate'))
        return json(
          valid
            ? { ok: true, issues: [], profiles: { balanced: 'balanced-2' } }
            : { ok: false, issues: [{ file: 'tools.yaml', line: 3, message: 'risk: invalid' }], profiles: {} },
        )
      if (init?.method === 'PUT') return json({ ok: true, issues: [], profiles: { balanced: 'balanced-2' } })
      return json(FILES)
    })
    const saved = vi.fn()
    render(<PolicyEditor onSaved={saved} />)
    const box = await screen.findByLabelText('Conținutul fișierului')
    fireEvent.change(box, { target: { value: 'tools:\n  - name: x\n    risk: launch\n' } })
    const save = screen.getByRole('button', { name: /Salvează/ })
    expect(save).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: /Validează/ }))
    expect(await screen.findByText('tools.yaml:3')).toBeInTheDocument()
    expect(save).toBeDisabled()
    valid = true
    fireEvent.change(box, { target: { value: 'tools:\n  - name: x\n    risk: write\n' } })
    fireEvent.click(screen.getByRole('button', { name: /Validează/ }))
    await waitFor(() => expect(save).toBeEnabled())
    fireEvent.click(save)
    await waitFor(() => expect(saved).toHaveBeenCalled())
    const put = fetchMock.mock.calls.find(([, i]) => i?.method === 'PUT')
    expect(JSON.parse(String(put?.[1]?.body))).toEqual({ content: 'tools:\n  - name: x\n    risk: write\n', base_sha256: 'abc' })
  })
})
