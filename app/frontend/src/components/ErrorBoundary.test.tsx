import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import '../i18n'
import { ErrorBoundary } from './ErrorBoundary'

function Boom(): never {
  throw new TypeError("Cannot read properties of undefined (reading 'id')")
}

describe('ErrorBoundary', () => {
  it('shows an error panel instead of an empty window', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Ecranul a întâmpinat o eroare.')
    expect(screen.getByRole('button', { name: 'Reîncarcă interfața' })).toBeInTheDocument()
  })
})
