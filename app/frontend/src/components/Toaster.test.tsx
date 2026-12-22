import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '../i18n'
import { dismissToast, toast } from '../lib/toast'
import { Toaster } from './Toaster'

describe('Toaster', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('removes ordinary notifications by itself, but never the critical ones', () => {
    render(<Toaster />)
    act(() => {
      toast('Salvat')
      toast('Atac oprit', 'danger')
    })
    act(() => void vi.advanceTimersByTime(60_000))
    expect(screen.queryByText('Salvat')).not.toBeInTheDocument()
    expect(screen.getByText('Atac oprit')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Închide' }))
    expect(screen.queryByText('Atac oprit')).not.toBeInTheDocument()
  })

  it('does not push a critical notification out when many others arrive', () => {
    render(<Toaster />)
    act(() => {
      toast('Atac oprit', 'danger')
      for (let i = 0; i < 6; i++) toast(`Nota ${i}`)
    })
    expect(screen.getByText('Atac oprit')).toBeInTheDocument()
    expect(screen.queryByText('Nota 0')).not.toBeInTheDocument()
    expect(screen.getAllByRole('status')).toHaveLength(4)
  })

  it('has an action, replaces by key and can be dismissed when it is over', () => {
    render(<Toaster />)
    const options = { key: 'approvals', sticky: true, action: { label: 'Deschide', href: '#/approvals' } }
    act(() => {
      toast('Un apel', 'warn', options)
      toast('Două apeluri', 'warn', options)
    })
    expect(screen.queryByText('Un apel')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Deschide' })).toHaveAttribute('href', '#/approvals')
    act(() => dismissToast('approvals'))
    expect(screen.queryByText('Două apeluri')).not.toBeInTheDocument()
  })

  it('stays at the top, away from the message box', () => {
    const { container } = render(<Toaster />)
    expect(container.firstElementChild).toHaveClass('top-28')
    expect(container.firstElementChild?.className).not.toMatch(/bottom-/)
  })
})
