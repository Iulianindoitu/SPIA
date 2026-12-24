import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { errorText } from '../components/chat/errors'
import { ApiError, type Attachment, type ChatEvent, type ChatMessage } from '../lib/api'
import { toast } from '../lib/toast'
import { useStable } from './useStable'

/** "Reading the whole document: part 2 of 5" while a long document is summarised. */
export type Reading = { name: string; current: number; total: number }

type Call = (onEvent: (event: ChatEvent) => void, signal: AbortSignal) => Promise<void>

/** The messages of the open conversation and the answer being streamed into them. A message, a
 *  retry and an override are the same thing here: a call that sends events (`run`). */
export function useChatStream() {
  const { t } = useTranslation()
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [streaming, setStreaming] = useState(false)
  const [reading, setReading] = useState<Reading | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)

  useEffect(() => () => abort.current?.abort(), [])

  const replace = (id: string, change: (m: ChatMessage) => ChatMessage) =>
    setMessages((prev) => prev.map((m) => (m.id === id ? change(m) : m)))

  /** `docs`: sent with the message, shown on the user's bubble at once. */
  const apply = (ev: Exclude<ChatEvent, { type: 'token' }>, docs: Attachment[]) => {
    switch (ev.type) {
      case 'user_message':
        setMessages((prev) => [...prev, { ...ev.message, attachments: docs }])
        break
      case 'assistant':
        setReading(null)
        setMessages((prev) => [...prev, ev.message])
        break
      case 'progress':
        if (ev.key === 'document.reading') setReading(ev)
        else {
          setReading(null)
          if (ev.key === 'document.read_failed') setNotice(t('chat.readFailed', { name: ev.name }))
        }
        break
      case 'analysis': {
        const { type: _type, ...analysis } = ev
        // attach the decision to the last user message (the one just analysed)
        setMessages((prev) => {
          const idx = prev.map((m) => m.role).lastIndexOf('user')
          if (idx < 0) return prev
          const updated = { ...prev[idx]!, run_id: analysis.id, analysis }
          return [...prev.slice(0, idx), updated, ...prev.slice(idx + 1)]
        })
        break
      }
      case 'blocked':
        toast(t('toast.blocked'), 'danger', { key: 'blocked' })
        if (ev.message) replace(ev.message.id, (m) => ({ ...m, status: 'blocked' }))
        break
      case 'overridden': {
        const { message: sent, override } = ev
        replace(sent.id, (m) => ({ ...m, status: sent.status, override }))
        toast(t('toast.overrideSent'), 'warn')
        break
      }
      case 'retry':
        setMessages((prev) => prev.filter((m) => m.id !== ev.removed))
        break
      case 'done':
        replace(ev.message.id, () => ev.message)
        break
      case 'error': {
        const failed = ev.message
        if (failed) replace(failed.id, () => failed)
        else setError(errorText(ev.key))
        break
      }
    }
  }

  const run = useStable(async (call: Call, docs: Attachment[] = []) => {
    setError(null)
    setNotice(null)
    setStreaming(true)
    const controller = new AbortController()
    abort.current = controller

    // The text is drawn at most once per frame, however fast the model writes.
    let text = ''
    let frame = 0
    const draw = () => {
      cancelAnimationFrame(frame)
      frame = 0
      if (!text) return
      const added = text
      text = ''
      setMessages((prev) => {
        const last = prev[prev.length - 1]
        if (!last || last.role !== 'assistant') return prev
        return [...prev.slice(0, -1), { ...last, content: last.content + added }]
      })
    }

    try {
      await call((ev) => {
        if (ev.type === 'token') {
          text += ev.delta
          frame ||= requestAnimationFrame(draw)
        } else {
          draw() // before anything else, so the order of the events is kept
          apply(ev, docs)
        }
      }, controller.signal)
    } catch (err) {
      draw()
      if (err instanceof DOMException && err.name === 'AbortError') {
        setMessages((prev) => prev.map((m) => (m.status === 'streaming' ? { ...m, status: 'interrupted' } : m)))
      } else if (err instanceof ApiError) {
        setError(err.kind === 'generic' ? errorText(err.message) : `errors.${err.kind}`)
      } else {
        setError('errors.generic')
      }
    } finally {
      abort.current = null
      setReading(null)
      setStreaming(false)
    }
  })

  const stop = useStable(() => abort.current?.abort())

  return { messages, setMessages, streaming, reading, notice, error, setError, run, stop }
}
