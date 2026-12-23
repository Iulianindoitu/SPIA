import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { formatAgo } from '../lib/format'
import { jsonTokens } from '../lib/jsonTokens'
import { JsonView } from './JsonView'

const VALUE = { to: ['a@b.md'], 'x "y"': -1.5e3, ok: true, none: null, text: 'a: 1, "b" <b>' }

describe('JsonView', () => {
  it('colours the text without changing it', () => {
    const json = JSON.stringify(VALUE, null, 2)
    expect(jsonTokens(json).map((t) => t.text).join('')).toBe(json)
    render(<JsonView value={VALUE} />)
    expect(screen.getByText('"to"')).toHaveClass('text-accent')
    expect(screen.getByText('true')).toHaveClass('text-review')
    expect(document.querySelector('b')).toBeNull() // never HTML
  })
})

describe('formatAgo', () => {
  it('picks the largest unit and never points to the future', () => {
    const now = Date.parse('2026-12-23T10:00:00Z')
    expect(formatAgo('2026-12-23T09:58:00Z', 'en', now)).toBe('2 min. ago')
    expect(formatAgo('2026-12-23T07:00:00Z', 'en', now)).toBe('3 hr. ago')
    expect(formatAgo('2026-12-23T10:00:09Z', 'en', now)).toBe('now')
  })
})
