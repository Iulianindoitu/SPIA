import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import '../i18n'
import { Toaster } from '../components/Toaster'
import { ProtectionBar } from '../components/chat/ProtectionBar'
import { api, type ChatMessage, type Conversation, uploadAttachment } from '../lib/api'
import { ChatScreen } from './ChatScreen'

vi.mock('../lib/api', async (original) => ({
  ...(await original<typeof import('../lib/api')>()),
  uploadAttachment: vi.fn(),
}))

const conv = (id: string, title: string): Conversation => ({
  id, title, model: 'm', created_utc: '', updated_utc: '', message_count: 1,
})
const answer = (id: string, content: string): ChatMessage => ({
  id, conversation_id: 'a', seq: 1, role: 'assistant', content, status: 'complete', model: 'm', created_utc: '',
  tokens_in: 1, tokens_out: 1, duration_ms: 1, error_key: null,
})

const history = new Map<string, (messages: ChatMessage[]) => void>()

beforeEach(() => {
  history.clear()
  vi.spyOn(api, 'conversations').mockResolvedValue([conv('a', 'Prima'), conv('b', 'A doua')])
  vi.spyOn(api, 'conversation').mockImplementation(
    (id) => new Promise((resolve) => history.set(id, (messages) => resolve({ conversation: conv(id, id), messages }))),
  )
  vi.spyOn(api, 'models').mockResolvedValue({ provider: 'ollama', models: [{ name: 'm' }] } as never)
  vi.spyOn(api, 'info').mockResolvedValue({ name: 'SPIA', version: '1', default_chat_model: 'm' })
  vi.spyOn(api, 'protection').mockResolvedValue({ level: 'protected', chat_protected: true, s2_active: true } as never)
})

describe('chat history', () => {
  it('shows a placeholder while a conversation loads, never the messages of another one', async () => {
    render(<ChatScreen />)
    expect(screen.getByTestId('history-loading')).toBeInTheDocument()
    await waitFor(() => expect(history.has('a')).toBe(true))
    history.get('a')!([answer('1', 'din prima')])
    expect(await screen.findByText('din prima')).toBeInTheDocument()
    expect(screen.queryByTestId('history-loading')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'A doua' }))
    expect(screen.queryByText('din prima')).not.toBeInTheDocument()
    expect(screen.getByTestId('history-loading')).toBeInTheDocument()
    await waitFor(() => expect(history.has('b')).toBe(true))
    history.get('b')!([])
    expect(await screen.findByText('Scrie un mesaj pentru a începe.')).toBeInTheDocument()
  })

  it('copies an answer and says so', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }))
    render(<><ChatScreen /><Toaster /></>)
    await waitFor(() => expect(history.has('a')).toBe(true))
    history.get('a')!([answer('1', '**gata**')])
    fireEvent.click(await screen.findByRole('button', { name: 'Copiază răspunsul' }))
    expect(writeText).toHaveBeenCalledWith('**gata**')
    expect(await screen.findByText('Copiat ✓')).toBeInTheDocument()
    vi.unstubAllGlobals()
  })

  it('deletes a conversation only after a confirmation', async () => {
    const del = vi.spyOn(api, 'deleteConversation').mockResolvedValue(undefined as never)
    render(<ChatScreen />)
    await screen.findByRole('button', { name: 'A doua' })
    const trash = () => screen.getAllByRole('button', { name: 'Șterge conversația' })[1]!
    fireEvent.click(trash())
    expect(screen.getByRole('dialog')).toHaveTextContent('„A doua”')
    fireEvent.click(screen.getByRole('button', { name: 'Anulează' }))
    expect(del).not.toHaveBeenCalled()
    fireEvent.click(trash())
    fireEvent.click(screen.getByRole('button', { name: 'Șterge' }))
    await waitFor(() => expect(del).toHaveBeenCalledWith('b'))
  })

  it('accepts a document dropped anywhere on the conversation', async () => {
    vi.mocked(uploadAttachment).mockReturnValue(new Promise(() => {}))
    render(<ChatScreen />)
    await screen.findByRole('option', { name: 'm' })
    const thread = screen.getByTestId('thread')
    fireEvent.dragOver(thread)
    expect(screen.getByText(/Eliberează pentru a atașa/)).toBeInTheDocument()
    fireEvent.drop(thread, { dataTransfer: { files: [new File(['x'], 'tabel.xlsx')] } })
    expect(screen.queryByText(/Eliberează pentru a atașa/)).not.toBeInTheDocument()
    expect(await screen.findByText('tabel.xlsx')).toBeInTheDocument()
  })
})

describe('ProtectionBar', () => {
  it('crosses S2 out when it does not work', () => {
    const props = { protect: true, disabled: false, onToggle: () => {} }
    const { rerender } = render(<ProtectionBar {...props} reduced={false} />)
    expect(screen.getByText('S2')).not.toHaveClass('line-through')
    rerender(<ProtectionBar {...props} reduced />)
    expect(screen.getByText('S2')).toHaveClass('line-through')
    expect(screen.getByRole('switch')).toHaveTextContent('ON, redusă')
  })
})
