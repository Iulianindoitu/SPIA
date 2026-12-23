import { undo } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import CodeEditor from './CodeEditor'

const view = (root: HTMLElement) =>
  EditorView.findFromDOM(root.querySelector('[data-editor]')!.shadowRoot!.querySelector<HTMLElement>('.cm-editor')!)!
const props = { onChange: () => {}, label: 'YAML', issues: [] }

/** Every style rule of the editor, however the library adds it to the shadow root. */
function rules(root: ShadowRoot): string[] {
  const sheets = [...(root.adoptedStyleSheets ?? []), ...[...root.querySelectorAll('style')].map((s) => s.sheet!)]
  return sheets.flatMap((s) => [...s.cssRules].map((r) => r.cssText))
}

describe('CodeEditor', () => {
  it('cannot undo past the opened text, nor into the text of another file', () => {
    const { container, rerender } = render(<CodeEditor key="a" {...props} value="first: 1" />)
    undo(view(container))
    expect(view(container).state.doc.toString()).toBe('first: 1')
    rerender(<CodeEditor key="b" {...props} value="second: 2" />)
    undo(view(container))
    expect(view(container).state.doc.toString()).toBe('second: 2')
  })

  it('marks the wrong line without the data: images that the CSP refuses', () => {
    const { container } = render(
      <CodeEditor value={'a: 1\nb: [2\n'} onChange={() => {}} label="YAML" issues={[{ line: 2, message: 'wrong' }]} />,
    )
    const root = container.querySelector('[data-editor]')!.shadowRoot!
    expect(root.querySelector('.cm-lintRange-error')?.textContent).toBe('b: [2')
    expect(root.querySelector('.cm-lint-marker-error')).not.toBeNull()
    // The last rule for each mark wins: it must be ours.
    const last = (name: string) => rules(root).filter((r) => r.includes(name)).at(-1) ?? ''
    expect(last('.cm-lintRange-error')).toMatch(/underline wavy/)
    expect(last('.cm-lint-marker-error')).toMatch(/background-color: var\(--danger\)/)
    expect(last('.cm-lintRange-error') + last('.cm-lint-marker-error')).not.toContain('data:')
  })
})
