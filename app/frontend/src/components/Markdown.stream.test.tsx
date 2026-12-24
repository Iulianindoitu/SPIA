import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'

import { Markdown } from './Markdown'

it('keeps what is already on the page while more text arrives', () => {
  const text = 'Primul paragraf.\n\n```\ncod\n```\n\nAl doilea'
  const { rerender } = render(<Markdown text={text} streaming />)
  const first = screen.getByText('Primul paragraf.')
  const code = screen.getByText('cod')
  rerender(<Markdown text={`${text} paragraf, mai lung.`} streaming />)
  expect(screen.getByText('Al doilea paragraf, mai lung.')).toBeInTheDocument()
  // The same elements: a selection in them is kept, and nothing is drawn again.
  expect(screen.getByText('Primul paragraf.')).toBe(first)
  expect(screen.getByText('cod')).toBe(code)
})
