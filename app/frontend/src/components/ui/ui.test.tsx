import { act, fireEvent, render, screen } from '@testing-library/react'
import { Settings, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import i18n from '../../i18n'
import { AccentPicker } from '../AccentPicker'
import { Button } from './Button'
import { Card } from './Card'
import { Drawer } from './Drawer'
import { EmptyState } from './EmptyState'
import { IconButton } from './IconButton'
import { Modal } from './Modal'
import { Skeleton } from './Skeleton'
import { TabPanel, Tabs } from './Tabs'
import { Tooltip } from './Tooltip'

const press = (key: string, shiftKey = false) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key, shiftKey })

describe('Button', () => {
  it('refuses clicks while loading and says so', () => {
    const onClick = vi.fn()
    render(<Button loading onClick={onClick}>Salvează</Button>)
    const button = screen.getByRole('button', { name: 'Salvează' })
    fireEvent.click(button)
    expect(onClick).not.toHaveBeenCalled()
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')
  })

  it('does not submit a form by accident; an icon button has a name', () => {
    render(<IconButton icon={Settings} label="Setări" />)
    expect(screen.getByRole('button', { name: 'Setări' })).toHaveAttribute('type', 'button')
  })
})

function Windows() {
  const [modal, setModal] = useState(false)
  const [drawer, setDrawer] = useState(false)
  return (
    <>
      <button onClick={() => setDrawer(true)}>deschide</button>
      <Drawer open={drawer} onClose={() => setDrawer(false)} title="Detalii">
        <button onClick={() => setModal(true)}>confirmă</button>
      </Drawer>
      <Modal open={modal} onClose={() => setModal(false)} title="Sigur?" footer={<button data-autofocus>Da</button>}>
        text
      </Modal>
    </>
  )
}

describe('Modal and Drawer', () => {
  it('keep Tab inside, close one at a time with Escape and give the focus back', () => {
    render(<Windows />)
    const opener = screen.getByText('deschide')
    opener.focus()
    fireEvent.click(opener)
    const drawer = screen.getByRole('dialog', { name: 'Detalii' })
    expect(drawer).toHaveAttribute('aria-modal', 'true')
    const close = screen.getByRole('button', { name: 'Închide' })
    expect(close).toHaveFocus()
    press('Tab', true)
    expect(screen.getByText('confirmă')).toHaveFocus()
    press('Tab')
    expect(close).toHaveFocus()

    const confirm = screen.getByText('confirmă')
    confirm.focus()
    fireEvent.click(confirm)
    expect(screen.getByText('Da')).toHaveFocus()
    press('Escape')
    expect(screen.queryByRole('dialog', { name: 'Sigur?' })).not.toBeInTheDocument()
    expect(drawer).toBeInTheDocument()
    expect(confirm).toHaveFocus()
    press('Escape')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
  })

  it('close with a click outside, not with one inside', () => {
    render(<Windows />)
    fireEvent.click(screen.getByText('deschide'))
    const drawer = screen.getByRole('dialog')
    fireEvent.mouseDown(drawer)
    expect(drawer).toBeInTheDocument()
    fireEvent.mouseDown(drawer.parentElement!)
    expect(drawer).not.toBeInTheDocument()
  })
})

describe('Tabs', () => {
  function Sample() {
    const [tab, setTab] = useState<'a' | 'b' | 'c'>('a')
    return (
      <>
        <Tabs id="t" label="Secțiuni" value={tab} onChange={setTab}
          items={[{ id: 'a', label: 'Unu' }, { id: 'b', label: 'Doi' }, { id: 'c', label: 'Trei' }]} />
        <TabPanel id="t" tab={tab}>conținut {tab}</TabPanel>
      </>
    )
  }

  it('moves with the arrows, wrapping around', () => {
    render(<Sample />)
    screen.getByRole('tab', { name: 'Unu' }).focus()
    press('ArrowLeft')
    expect(screen.getByRole('tab', { name: 'Trei' })).toHaveFocus()
    expect(screen.getByRole('tabpanel', { name: 'Trei' })).toHaveTextContent('conținut c')
    press('ArrowRight')
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Unu')
  })
})

describe('Tooltip', () => {
  afterEach(() => vi.useRealTimers())

  it('appears after 300 ms and disappears when the pointer leaves', () => {
    vi.useFakeTimers()
    render(<Tooltip text="Explicație"><button>S1</button></Tooltip>)
    const anchor = screen.getByText('S1').parentElement!
    fireEvent.mouseEnter(anchor)
    act(() => void vi.advanceTimersByTime(299))
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    act(() => void vi.advanceTimersByTime(1))
    expect(screen.getByRole('tooltip')).toHaveTextContent('Explicație')
    fireEvent.mouseLeave(anchor)
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })
})

describe('simple components', () => {
  it('render their slots, in the chosen language', async () => {
    await i18n.changeLanguage('en')
    render(
      <Card header="Antet" footer="Subsol">
        <Skeleton count={2} />
        <EmptyState icon={ShieldCheck} title="Nimic" message="Încă" action={<Button>Începe</Button>} />
      </Card>,
    )
    expect(screen.getByRole('status', { name: 'Loading…' }).children).toHaveLength(2)
    for (const text of ['Antet', 'Subsol', 'Nimic', 'Încă', 'Începe']) expect(screen.getByText(text)).toBeInTheDocument()
    await i18n.changeLanguage('ro')
  })
})

describe('AccentPicker', () => {
  it('applies the accent at once, keeps it, and sends it to the service', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}'))
    ;(window as unknown as { __spiaToken?: string }).__spiaToken = 'x'
    render(<AccentPicker />)
    fireEvent.click(screen.getByRole('radio', { name: 'Turcoaz' }))
    expect(document.documentElement.dataset.accent).toBe('teal')
    expect(screen.getByRole('radio', { name: 'Turcoaz' })).toBeChecked()
    expect(localStorage.getItem('spia.accent')).toBe('teal')
    await vi.waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining('/ui-preferences'),
        expect.objectContaining({ method: 'PUT', body: '{"accent":"teal"}' }),
      ),
    )
  })
})
