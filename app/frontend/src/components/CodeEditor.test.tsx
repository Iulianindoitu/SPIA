import { undo } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import CodeEditor from './CodeEditor'

const view = (root: HTMLElement) =>
  EditorView.findFromDOM(root.querySelector('[data-editor]')!.shadowRoot!.querySelector<HTMLElement>('.cm-editor')!)!
const props = { onChange: () => {}, label: 'YAML', issues: [] }

describe('CodeEditor', () => {
  it('cannot undo past the opened text, nor into the text of another file', () => {
    const { container, rerender } = render(<CodeEditor key="a" {...props} value="first: 1" />)
    undo(view(container))
    expect(view(container).state.doc.toString()).toBe('first: 1')
    rerender(<CodeEditor key="b" {...props} value="second: 2" />)
    undo(view(container))
    expect(view(container).state.doc.toString()).toBe('second: 2')
  })
})
