import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import '../i18n'
import { Sidebar } from './Sidebar'

describe('Sidebar', () => {
  afterEach(() => vi.restoreAllMocks())

  it('shows how many tool calls wait for approval, and nothing when none do', () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}'))
    const props = { active: 'chat' as const, provider: null, theme: 'dark' as const, onToggleTheme: () => {} }
    const { rerender } = render(<Sidebar {...props} pendingApprovals={2} />)
    expect(screen.getByLabelText('2 apeluri așteaptă aprobarea')).toHaveTextContent('2')
    rerender(<Sidebar {...props} pendingApprovals={0} />)
    expect(screen.queryByLabelText(/așteaptă aprobarea/)).not.toBeInTheDocument()
  })
})
