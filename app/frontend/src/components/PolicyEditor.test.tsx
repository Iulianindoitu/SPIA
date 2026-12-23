import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '../i18n'
import { resetTokenCache } from '../lib/api'
import type { CodeEditorProps } from './CodeEditor'
import { PolicyEditor } from './PolicyEditor'

// CodeMirror needs a real layout: here a plain text box stands for it (ui_check.py opens the
// real one in Edge).
vi.mock('./CodeEditor', () => ({
  default: ({ value, onChange, label, issues }: CodeEditorProps) => (
    <textarea aria-label={label} data-lines={issues.map((i) => i.line).join()} value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}))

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
    await screen.findByRole('option', { name: 'tools.yaml' })
    await waitFor(() => expect(document.querySelector('[data-lines]')).toBeInTheDocument())
    const box = screen.getByLabelText('Conținutul fișierului')
    fireEvent.change(box, { target: { value: 'tools:\n  - name: x\n    risk: launch\n' } })
    const save = screen.getByRole('button', { name: /Salvează/ })
    expect(save).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: /Validează/ }))
    expect(await screen.findByText('tools.yaml:3')).toBeInTheDocument()
    expect(box).toHaveAttribute('data-lines', '3') // marked in the editor too
    expect(save).toBeDisabled()
    valid = true
    fireEvent.change(box, { target: { value: 'tools:\n  - name: x\n    risk: write\n' } })
    fireEvent.click(screen.getByRole('button', { name: /Validează/ }))
    await waitFor(() => expect(save).toBeEnabled())
    fireEvent.click(save)
    const dialog = screen.getByRole('dialog')
    expect(dialog.querySelector('[data-kind=del]')).toHaveTextContent('risk: read')
    expect(dialog.querySelector('[data-kind=add]')).toHaveTextContent('risk: write')
    expect(fetchMock.mock.calls.some(([, i]) => i?.method === 'PUT')).toBe(false)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvează acum' }))
    await waitFor(() => expect(saved).toHaveBeenCalled())
    const put = fetchMock.mock.calls.find(([, i]) => i?.method === 'PUT')
    expect(JSON.parse(String(put?.[1]?.body))).toEqual({ content: 'tools:\n  - name: x\n    risk: write\n', base_sha256: 'abc' })
  })

  it('checks by itself after the typing stops, and Cancel brings back the saved text', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
      json(String(input).includes('/validate') ? { ok: true, issues: [], profiles: { strict: 'strict-1' } } : FILES),
    )
    render(<PolicyEditor onSaved={() => {}} />)
    await waitFor(() => expect(document.querySelector('[data-lines]')).toHaveValue(FILES[0]!.content))
    const box = screen.getByLabelText('Conținutul fișierului')
    fireEvent.change(box, { target: { value: 'tools: []' } })
    fireEvent.change(box, { target: { value: 'tools: [] # x' } })
    expect(await screen.findByText(/strict-1/, undefined, { timeout: 2000 })).toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes('/validate'))).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: /Anulează/ }))
    expect(box).toHaveValue(FILES[0]!.content)
    expect(screen.queryByText('modificări nesalvate')).not.toBeInTheDocument()
  })
})
