import { CircleAlert, EyeOff, Plus, Send, Shield, ShieldOff, Square, Trash2 } from 'lucide-react'
import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { DecisionCard, HighlightedText } from '../components/DecisionCard'
import { Markdown } from '../components/Markdown'
import {
  api,
  ApiError,
  type ChatEvent,
  type ChatMessage,
  type Conversation,
  streamMessage,
} from '../lib/api'

const MAX_CHARS = 20_000 // RF40

const ERROR_TEXT: Record<string, string> = {
  'provider.unreachable': 'provider.unreachableHelp',
  'provider.timeout': 'provider.timeoutHelp',
  'provider.bad_response': 'provider.badResponseHelp',
  'provider.model_not_found': 'provider.modelNotFoundHelp',
  'chat.busy': 'errors.busy',
  'input.invalid': 'errors.invalidInput',
}

function errorText(key: string | null): string {
  return (key && ERROR_TEXT[key]) || 'errors.generic'
}

export function ChatScreen() {
  const { t } = useTranslation()
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [models, setModels] = useState<string[]>([])
  const [draftModel, setDraftModel] = useState<string>('')
  const [draft, setDraft] = useState('')
  const [streaming, setStreaming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Protection ON/OFF (CM-03). OFF = shadow mode; remembered between sessions.
  const [protect, setProtect] = useState<boolean>(
    () => globalThis.localStorage?.getItem('spia.protection') !== 'off',
  )
  const toggleProtect = () =>
    setProtect((on) => {
      globalThis.localStorage?.setItem('spia.protection', on ? 'off' : 'on')
      return !on
    })
  const abortRef = useRef<AbortController | null>(null)
  // A conversation created by `send` is already being filled by the stream: loading its
  // (still incomplete) history from the server would overwrite the live messages.
  const skipLoadRef = useRef<string | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)

  const active = conversations.find((c) => c.id === activeId) ?? null
  const currentModel = active?.model ?? draftModel

  const reloadConversations = useCallback(async () => {
    try {
      setConversations(await api.conversations())
    } catch (err) {
      setError(err instanceof ApiError ? `errors.${err.kind}` : 'errors.generic')
    }
  }, [])

  // initial load: conversations + installed models
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const list = await api.conversations()
        if (cancelled) return
        setConversations(list)
        setActiveId((current) => current ?? list[0]?.id ?? null) // reopen the latest one
      } catch (err) {
        setError(err instanceof ApiError ? `errors.${err.kind}` : 'errors.generic')
      }
      try {
        const [list, info] = await Promise.all([api.models(), api.info()])
        if (cancelled) return
        const names = list.models.map((m) => m.name)
        const preferred = info.default_chat_model
        setModels(names)
        setDraftModel(names.includes(preferred) ? preferred : (names[0] ?? ''))
      } catch {
        /* the sidebar already shows the provider state */
      }
    })()
    return () => {
      cancelled = true
    }
  }, [reloadConversations])

  // load messages when the active conversation changes
  useEffect(() => {
    if (!activeId) return
    if (skipLoadRef.current === activeId) {
      skipLoadRef.current = null
      return
    }
    let cancelled = false
    void api.conversation(activeId).then(
      (detail) => !cancelled && setMessages(detail.messages),
      () => !cancelled && setError('errors.generic'),
    )
    return () => {
      cancelled = true
    }
  }, [activeId])

  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ block: 'end' })
  }, [messages])

  useEffect(() => () => abortRef.current?.abort(), [])

  const selectConversation = (id: string | null) => {
    if (streaming) return
    setError(null)
    if (id === null) setMessages([])
    setActiveId(id)
  }

  const onEvent = (ev: ChatEvent) => {
    switch (ev.type) {
      case 'user_message':
      case 'assistant':
        setMessages((prev) => [...prev, ev.message])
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
        if (ev.message) {
          const blocked = ev.message
          setMessages((prev) =>
            prev.map((m) => (m.id === blocked.id ? { ...m, status: 'blocked' } : m)),
          )
        }
        break
      case 'token':
        setMessages((prev) => {
          const last = prev[prev.length - 1]
          if (!last || last.role !== 'assistant') return prev
          return [...prev.slice(0, -1), { ...last, content: last.content + ev.delta }]
        })
        break
      case 'done':
        setMessages((prev) => prev.map((m) => (m.id === ev.message.id ? ev.message : m)))
        break
      case 'error':
        if (ev.message) {
          const failed = ev.message
          setMessages((prev) => prev.map((m) => (m.id === failed.id ? failed : m)))
        } else {
          setError(errorText(ev.key))
        }
        break
    }
  }

  const send = async () => {
    const content = draft
    if (!content.trim() || content.length > MAX_CHARS || streaming || !currentModel) return
    setError(null)
    setStreaming(true)
    const controller = new AbortController()
    abortRef.current = controller
    try {
      let convId = activeId
      if (!convId) {
        const conv = await api.createConversation(currentModel)
        convId = conv.id
        skipLoadRef.current = conv.id
        setConversations((prev) => [conv, ...prev])
        setActiveId(conv.id)
        setMessages([])
      }
      setDraft('')
      await streamMessage(convId, content, onEvent, controller.signal, protect)
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setMessages((prev) =>
          prev.map((m) => (m.status === 'streaming' ? { ...m, status: 'interrupted' } : m)),
        )
      } else if (err instanceof ApiError) {
        setError(err.kind === 'generic' ? errorText(err.message) : `errors.${err.kind}`)
      } else {
        setError('errors.generic')
      }
    } finally {
      abortRef.current = null
      setStreaming(false)
      void reloadConversations()
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      void send()
    }
  }

  const changeModel = async (model: string) => {
    if (active) {
      const updated = await api.updateConversation(active.id, { model })
      setConversations((prev) => prev.map((c) => (c.id === updated.id ? updated : c)))
    } else {
      setDraftModel(model)
    }
  }

  const remove = async (conv: Conversation) => {
    if (!window.confirm(t('chat.confirmDelete', { title: conv.title || t('chat.untitled') }))) return
    await api.deleteConversation(conv.id)
    if (conv.id === activeId) selectConversation(null)
    await reloadConversations()
  }

  return (
    <div className="flex h-full overflow-hidden">
      {/* conversation list */}
      <aside className="flex w-64 shrink-0 flex-col border-r border-border bg-surface">
        <div className="p-3">
          <button
            type="button"
            onClick={() => selectConversation(null)}
            disabled={streaming}
            className="flex w-full items-center justify-center gap-2 rounded-md bg-accent px-3 py-2 text-sm font-medium text-accent-text disabled:opacity-60"
          >
            <Plus aria-hidden size={16} />
            {t('chat.newConversation')}
          </button>
        </div>
        <h2 className="px-4 pb-1 text-xs font-medium uppercase tracking-wide text-muted">
          {t('chat.conversations')}
        </h2>
        <ul className="flex-1 overflow-y-auto px-2 pb-2">
          {conversations.length === 0 && (
            <li className="px-2 py-1 text-sm text-muted">{t('chat.empty')}</li>
          )}
          {conversations.map((c) => (
            <li key={c.id} className="group flex items-center">
              <button
                type="button"
                onClick={() => selectConversation(c.id)}
                aria-current={c.id === activeId ? 'true' : undefined}
                className={`flex-1 truncate rounded-md px-2 py-1.5 text-left text-sm ${
                  c.id === activeId ? 'bg-surface-2 font-medium' : 'hover:bg-surface-2'
                }`}
              >
                {c.title || t('chat.untitled')}
              </button>
              <button
                type="button"
                onClick={() => void remove(c)}
                aria-label={t('chat.delete')}
                title={t('chat.delete')}
                className="invisible rounded p-1 text-muted hover:text-danger group-hover:visible focus:visible"
              >
                <Trash2 aria-hidden size={14} />
              </button>
            </li>
          ))}
        </ul>
      </aside>

      {/* thread */}
      <section className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-4 border-b border-border px-6 py-3">
          <h1 className="truncate text-base font-semibold">
            {active?.title || t('chat.newConversation')}
          </h1>
          <button
            type="button"
            role="switch"
            aria-checked={protect}
            aria-label={t('protection.toggle')}
            onClick={toggleProtect}
            disabled={streaming}
            className={`ml-auto inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-semibold ${
              protect ? 'border-ok/50 bg-ok/10 text-ok' : 'border-warn/60 bg-warn/15 text-warn'
            }`}
          >
            {protect ? <Shield aria-hidden size={14} /> : <ShieldOff aria-hidden size={14} />}
            {t('protection.label')}: {protect ? t('protection.on') : t('protection.off')}
          </button>
          <label className="flex items-center gap-2 text-sm">
            <span className="text-muted">{t('chat.model')}</span>
            <select
              value={currentModel}
              onChange={(e) => void changeModel(e.target.value)}
              disabled={streaming}
              className="rounded-md border border-border bg-surface px-2 py-1 font-mono text-xs"
            >
              {models.length === 0 && <option value="">{t('chat.noModels')}</option>}
              {currentModel && !models.includes(currentModel) && (
                <option value={currentModel}>{currentModel}</option>
              )}
              {models.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
        </header>

        {!protect && (
          <p
            role="status"
            className="flex items-center gap-2 border-b border-warn/40 bg-warn/15 px-6 py-1.5 text-xs font-medium text-warn"
          >
            <EyeOff aria-hidden size={12} />
            {t('protection.offBanner')}
          </p>
        )}

        <div className="relative flex-1 overflow-y-auto overflow-x-hidden px-6 py-4" aria-live="polite">
          {messages.length === 0 && !streaming && (
            <p className="mt-16 text-center text-muted">{t('chat.start')}</p>
          )}
          <ol className="mx-auto max-w-3xl space-y-4">
            {messages.map((m) => (
              <MessageItem key={m.id} message={m} />
            ))}
          </ol>
          <div ref={bottomRef} />
        </div>

        {error && (
          <p role="alert" className="mx-6 mb-2 flex items-center gap-2 text-sm text-danger">
            <CircleAlert aria-hidden size={14} />
            {t(error)}
          </p>
        )}

        <div className="border-t border-border px-6 py-3">
          <div className="mx-auto flex max-w-3xl items-end gap-2">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={t('chat.placeholder')}
              aria-label={t('chat.placeholder')}
              rows={Math.min(8, Math.max(1, draft.split('\n').length))}
              className="flex-1 resize-none rounded-md border border-border bg-surface px-3 py-2 text-sm"
            />
            {streaming ? (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-sm"
              >
                <Square aria-hidden size={14} />
                {t('chat.stop')}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void send()}
                disabled={!draft.trim() || draft.length > MAX_CHARS || !currentModel}
                className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-2 text-sm font-medium text-accent-text disabled:opacity-50"
              >
                <Send aria-hidden size={14} />
                {t('chat.send')}
              </button>
            )}
          </div>
          {draft.length > MAX_CHARS * 0.9 && (
            <p
              className={`mx-auto mt-1 max-w-3xl text-right text-xs ${
                draft.length > MAX_CHARS ? 'text-danger' : 'text-muted'
              }`}
            >
              {t('chat.tooLong', { count: draft.length })}
            </p>
          )}
        </div>
      </section>
    </div>
  )
}

function MessageItem({ message: m }: { message: ChatMessage }) {
  const { t } = useTranslation()
  if (m.role === 'user') {
    return (
      <li className="flex flex-col items-end">
        <div
          className={`max-w-[85%] whitespace-pre-wrap rounded-lg px-4 py-2 text-sm [overflow-wrap:anywhere] ${
            m.status === 'blocked'
              ? 'border border-danger/50 bg-danger/10 text-text line-through decoration-danger/40'
              : 'bg-accent text-accent-text'
          }`}
        >
          <span className="sr-only">{t('chat.you')}: </span>
          <HighlightedText text={m.content} analysis={m.analysis} />
        </div>
        {m.analysis && (
          <div className="w-full max-w-[85%]">
            <DecisionCard analysis={m.analysis} blocked={m.status === 'blocked'} />
          </div>
        )}
      </li>
    )
  }
  const seconds = m.duration_ms != null ? (m.duration_ms / 1000).toFixed(1) : null
  return (
    <li className="flex">
      <div className="max-w-[85%] rounded-lg border border-border bg-surface px-4 py-2 text-sm [overflow-wrap:anywhere]">
        <span className="sr-only">{t('chat.assistant')}: </span>
        {m.content ? <Markdown text={m.content} /> : null}
        {m.status === 'streaming' && (
          <span aria-hidden className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-muted align-middle" />
        )}
        {m.status === 'interrupted' && (
          <p className="mt-1 text-xs italic text-muted">{t('chat.interrupted')}</p>
        )}
        {m.status === 'error' && (
          <p className="mt-1 flex items-center gap-1 text-xs text-danger">
            <CircleAlert aria-hidden size={12} />
            {t(errorText(m.error_key))}
          </p>
        )}
        {m.status === 'complete' && m.tokens_out != null && seconds && (
          <p className="mt-1 text-right text-[11px] text-muted">
            {t('chat.stats', { tokens: m.tokens_out, seconds })}
          </p>
        )}
      </div>
    </li>
  )
}
