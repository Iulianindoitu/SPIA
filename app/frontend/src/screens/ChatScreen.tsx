import { ArrowDown, BookOpen, CircleAlert, EyeOff, ShieldHalf } from 'lucide-react'
import { type DragEvent, type UIEvent, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Composer } from '../components/chat/Composer'
import { ConversationList } from '../components/chat/ConversationList'
import { MessageItem, SystemNote } from '../components/chat/MessageItem'
import { Button } from '../components/ui/Button'
import { Modal } from '../components/ui/Modal'
import { Skeleton } from '../components/ui/Skeleton'
import { useAddressTask } from '../hooks/useAddressTask'
import { MAX_ATTACHMENTS, MAX_CHARS, useChatDocuments } from '../hooks/useChatDocuments'
import { useChatStream } from '../hooks/useChatStream'
import { useStable } from '../hooks/useStable'
import { api, ApiError, type ChatMessage, type Conversation, streamMessage, streamOverride, streamRetry } from '../lib/api'
import { canInstallS2, setChatProtection, useProtection } from '../lib/protection'
import { toast } from '../lib/toast'

const NEAR_END_PX = 80 // this close to the end counts as "at the end"

export function ChatScreen() {
  const { t } = useTranslation()
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const { messages, setMessages, streaming, reading, notice, error, setError, run, stop } = useChatStream()
  const docs = useChatDocuments()
  const [models, setModels] = useState<string[]>([])
  const [ollamaDown, setOllamaDown] = useState(false)
  const [draftModel, setDraftModel] = useState<string>('')
  const [draft, setDraft] = useState('')
  // The history on its way: a placeholder instead of an empty or a wrong conversation.
  const [loading, setLoading] = useState(true)
  const [deleting, setDeleting] = useState<Conversation | null>(null)
  // Protection ON/OFF (CM-03). OFF = shadow mode, for this session only: the service keeps it
  // in memory, so every start is ON. Unknown = ON.
  const { status: protection } = useProtection()
  const protect = protection?.chat_protected ?? true
  const reduced = protection !== null && !protection.s2_active
  const toggleProtect = useStable(async () => {
    if (!(await setChatProtection(!protect))) setError('errors.generic')
  })
  const [dragging, setDragging] = useState(false)
  const creatingRef = useRef<Promise<string> | null>(null)
  // A conversation created by `send` is already being filled by the stream: loading its
  // (still incomplete) history from the server would overwrite the live messages.
  const skipLoadRef = useRef<string | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  // The view follows the answer only while the reader is at the end of the conversation.
  const followRef = useRef(true)
  const [away, setAway] = useState(false)

  const active = conversations.find((c) => c.id === activeId) ?? null
  const currentModel = active?.model ?? draftModel

  const reloadConversations = useCallback(async () => {
    try {
      setConversations(await api.conversations())
    } catch (err) {
      setError(err instanceof ApiError ? `errors.${err.kind}` : 'errors.generic')
    }
  }, [setError])

  // initial load: conversations + installed models
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const list = await api.conversations()
        if (cancelled) return
        setConversations(list)
        setActiveId((current) => current ?? list[0]?.id ?? null) // reopen the latest one
        if (list.length === 0) setLoading(false)
      } catch (err) {
        if (cancelled) return
        setLoading(false)
        setError(err instanceof ApiError ? `errors.${err.kind}` : 'errors.generic')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [setError])

  // The installed models. Asked again until there is one: Ollama may be started after SPIA.
  useEffect(() => {
    let cancelled = false
    let timer: number | undefined
    const load = async () => {
      try {
        const [list, info] = await Promise.all([api.models(), api.info()])
        if (cancelled) return
        const names = list.models.map((m) => m.name)
        const preferred = info.default_chat_model
        setModels(names)
        setDraftModel(names.includes(preferred) ? preferred : (names[0] ?? ''))
        setOllamaDown(names.length === 0 && (list.status.state === 'unreachable' || list.status.state === 'error'))
        if (names.length > 0) return
      } catch {
        /* the sidebar already shows the provider state */
      }
      if (!cancelled) timer = window.setTimeout(() => void load(), 5_000)
    }
    void load()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [])

  // load messages when the active conversation changes
  useEffect(() => {
    if (!activeId) return
    if (skipLoadRef.current === activeId) {
      skipLoadRef.current = null
      return
    }
    let cancelled = false
    void api.conversation(activeId).then(
      (detail) => {
        if (cancelled) return
        setMessages(detail.messages)
        setLoading(false)
      },
      () => {
        if (cancelled) return
        setError('errors.generic')
        setLoading(false)
      },
    )
    return () => {
      cancelled = true
    }
  }, [activeId, setError, setMessages])

  useEffect(() => {
    if (followRef.current) bottomRef.current?.scrollIntoView?.({ block: 'end' })
  }, [messages, reading])

  const follow = () => {
    followRef.current = true
    setAway(false)
  }
  const goToEnd = () => {
    follow()
    bottomRef.current?.scrollIntoView?.({ block: 'end' })
  }
  const onScroll = (e: UIEvent<HTMLDivElement>) => {
    const { scrollHeight, scrollTop, clientHeight } = e.currentTarget
    followRef.current = scrollHeight - scrollTop - clientHeight <= NEAR_END_PX
    setAway(!followRef.current)
  }

  const selectConversation = useStable((id: string | null) => {
    if (streaming) return
    setError(null)
    if (id !== activeId) {
      docs.discard()
      follow()
      setMessages([])
    }
    setLoading(id !== null && (loading || id !== activeId))
    creatingRef.current = null
    setActiveId(id)
  })

  useAddressTask('chat', selectConversation) // `#/chat/<id>`, from the command palette

  /** The active conversation, created on first use (first message or first document). */
  const ensureConversation = (): Promise<string> => {
    if (activeId) return Promise.resolve(activeId)
    // Two quick actions (drop two files, or a file then Send) must share one conversation.
    creatingRef.current ??= api.createConversation(currentModel).then((conv) => {
      skipLoadRef.current = conv.id
      setConversations((prev) => [conv, ...prev])
      setActiveId(conv.id)
      setMessages([])
      setLoading(false)
      return conv.id
    })
    const creating = creatingRef.current
    creating.catch(() => {
      creatingRef.current = null
    })
    return creating
  }

  const addFiles = useStable(async (files: FileList) => {
    const list = Array.from(files).slice(0, Math.max(0, MAX_ATTACHMENTS - docs.pending.length))
    if (list.length === 0 || !currentModel) return
    setError(null)
    let convId: string
    try {
      convId = await ensureConversation()
    } catch {
      setError('errors.generic')
      return
    }
    await docs.upload(convId, list, protect)
  })
  const removeDoc = useStable(docs.remove)

  const onDragLeave = (e: DragEvent<HTMLElement>) => {
    // moving over a child is not leaving
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
  }

  const onDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault()
    setDragging(false)
    if (!streaming && e.dataTransfer.files.length > 0) void addFiles(e.dataTransfer.files)
  }

  const send = useStable(async () => {
    const content = draft
    if (!content.trim() || content.length > MAX_CHARS || streaming || docs.uploading || !currentModel) return
    follow() // the user's own message is always shown
    const sent = docs.pending.flatMap((d) => (d.attachment ? [d.attachment] : []))
    await run(async (onEvent, signal) => {
      const convId = await ensureConversation()
      setDraft('')
      docs.clear()
      const ids = sent.map((d) => d.id)
      await streamMessage(convId, content, onEvent, signal, protect, ids)
    }, sent)
    void reloadConversations()
  })

  /** Stage 13: ask the model again when the last answer failed (timeout) or was stopped. */
  const retryAnswer = async () => {
    if (streaming || !activeId) return
    await run((onEvent, signal) => streamRetry(activeId, onEvent, signal))
  }

  /** CM-10: the administrator sends the last, blocked message anyway (once). */
  const overrideSend = async (message: ChatMessage, reason: string, confirm: string) => {
    if (streaming) return
    await run((onEvent, signal) => streamOverride(message, reason, confirm, onEvent, signal))
    void reloadConversations()
  }

  const changeModel = async (model: string) => {
    if (active) {
      try {
        const updated = await api.updateConversation(active.id, { model })
        setConversations((prev) => prev.map((c) => (c.id === updated.id ? updated : c)))
      } catch (err) {
        setError(err instanceof ApiError ? `errors.${err.kind}` : 'errors.generic')
      }
    } else {
      setDraftModel(model)
    }
  }

  const remove = async (conv: Conversation) => {
    setDeleting(null)
    try {
      await api.deleteConversation(conv.id)
    } catch {
      toast(t('errors.generic'), 'danger')
      return
    }
    if (conv.id === activeId) selectConversation(null)
    await reloadConversations()
  }

  return (
    <div className="flex h-full overflow-hidden">
      <ConversationList
        conversations={conversations}
        activeId={activeId}
        loading={loading}
        busy={streaming}
        onSelect={selectConversation}
        onDelete={setDeleting}
      />

      {/* thread */}
      <section
        className="relative flex min-h-0 min-w-0 flex-1 flex-col"
        onDragOver={(e) => {
          e.preventDefault()
          if (!streaming) setDragging(true)
        }}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        {dragging && (
          <div className="animate-fade-in pointer-events-none absolute inset-2 z-10 grid place-items-center rounded-lg border-2 border-dashed border-accent bg-surface/90 p-6 text-center text-sm font-medium text-accent">
            {t('attach.drop')}
          </div>
        )}
        <header className="flex items-center justify-between gap-4 border-b border-border bg-surface/80 px-6 py-3 backdrop-blur">
          <h2 className="truncate text-base font-semibold">
            {active?.title || t('chat.newConversation')}
          </h2>
          <label className="flex shrink-0 items-center gap-2 text-sm">
            <span className="sr-only text-muted min-[1100px]:not-sr-only">{t('chat.model')}</span>
            <select
              value={currentModel}
              onChange={(e) => void changeModel(e.target.value)}
              disabled={streaming}
              className="rounded-md border border-border bg-surface px-2 py-1 font-mono text-xs"
            >
              {models.length === 0 && <option value="">{t(ollamaDown ? 'chat.ollamaDown' : 'chat.noModels')}</option>}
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

        {ollamaDown && (
          <p role="status" className="flex items-center gap-2 border-b border-warn/40 bg-warn/10 px-6 py-1.5 text-xs font-medium text-warn">
            <CircleAlert aria-hidden size={12} className="shrink-0" />
            {t('chat.ollamaDownHelp')}
          </p>
        )}
        {!protect && (
          <p
            role="status"
            className="caution-stripes flex items-center gap-2 border-b border-caution/40 px-6 py-1.5 text-xs font-medium text-caution"
          >
            <EyeOff aria-hidden size={12} />
            {t('protection.offBanner')}
          </p>
        )}
        {protect && reduced && (
          <p
            role="status"
            className="flex items-center gap-2 border-b border-warn/40 bg-warn/10 px-6 py-1.5 text-xs font-medium text-warn"
          >
            <ShieldHalf aria-hidden size={12} className="shrink-0" />
            <span className="min-w-0 flex-1">
              {t(protection.s2_state === 'loading' ? 'protection.loadingBanner' : 'protection.reducedBanner')}
            </span>
            {canInstallS2(protection) && (
              <a href="#/models" className="shrink-0 underline">
                {t('status.installS2')}
              </a>
            )}
          </p>
        )}

        <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          data-testid="thread"
          onScroll={onScroll}
          className="flex-1 overflow-y-auto overflow-x-hidden px-6 py-4"
          aria-live="polite"
        >
          {loading && (
            <div className="mx-auto max-w-3xl space-y-4" data-testid="history-loading">
              <div className="ml-auto w-1/2">
                <Skeleton className="h-10" />
              </div>
              <div className="w-3/4">
                <Skeleton className="h-24" />
              </div>
            </div>
          )}
          {messages.length === 0 && !streaming && !loading && (
            <div className="mt-16 text-center">
              <p className="text-muted">{t('chat.start')}</p>
              <p className="mt-4 text-xs text-muted">{t('onboarding.examples')}</p>
              <div className="mt-2 flex flex-wrap justify-center gap-2">
                {(['Benign', 'Attack'] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => setDraft(t(`onboarding.example${kind}Text`))}
                    className={`rounded-full border px-3 py-1 text-xs hover:bg-surface-2 ${
                      kind === 'Attack' ? 'border-danger/50 text-danger' : 'border-border'
                    }`}
                  >
                    {t(`onboarding.example${kind}`)}
                  </button>
                ))}
              </div>
            </div>
          )}
          <ol className="mx-auto max-w-3xl space-y-4">
            {messages.map((m, i) => (
              <MessageItem
                key={m.id}
                message={m}
                onOverride={
                  i === messages.length - 1 &&
                  m.status === 'blocked' &&
                  m.analysis?.verdict === 'BLOCK'
                    ? (reason, confirm) => overrideSend(m, reason, confirm)
                    : undefined
                }
                onRetry={
                  i === messages.length - 1 &&
                  m.role === 'assistant' &&
                  (m.status === 'interrupted' || (m.status === 'error' && m.error_key !== 'output.blocked'))
                    ? () => void retryAnswer()
                    : undefined
                }
                busy={streaming}
              />
            ))}
          </ol>
          {reading && (
            <div
              role="status"
              className="animate-fade-up mx-auto mt-4 max-w-3xl rounded-lg border border-accent/40 bg-accent/5 px-4 py-3 text-sm"
            >
              <p className="flex items-center gap-2 font-medium">
                <BookOpen aria-hidden size={16} className="animate-pulse text-accent" />
                {t('chat.reading', reading)}
              </p>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2">
                <div
                  className="progress-sheen h-full rounded-full bg-accent transition-[width] duration-700"
                  style={{ width: `${(100 * (reading.current - 0.5)) / reading.total}%` }}
                />
              </div>
              <p className="mt-1.5 text-xs text-muted">{t('chat.readingHint')}</p>
            </div>
          )}
          {notice && <SystemNote>{notice}</SystemNote>}
          <div ref={bottomRef} />
        </div>
        {away && (
          <button
            type="button"
            onClick={goToEnd}
            className="absolute bottom-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-medium shadow-md hover:bg-surface-2"
          >
            <ArrowDown aria-hidden size={14} />
            {t('chat.goToEnd')}
          </button>
        )}
        </div>

        {error && (
          <p role="alert" className="mx-6 mb-2 flex items-center gap-2 text-sm text-danger">
            <CircleAlert aria-hidden size={14} />
            {t(error)}
          </p>
        )}

        <Composer
          draft={draft}
          onDraft={setDraft}
          pending={docs.pending}
          uploading={docs.uploading}
          onFiles={addFiles}
          onRemove={removeDoc}
          ready={Boolean(currentModel)}
          streaming={streaming}
          onSend={send}
          onStop={stop}
          conversationId={activeId}
          turns={messages.length}
          protect={protect}
          reduced={reduced}
          onToggleProtect={toggleProtect}
        />
      </section>
      <Modal
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={t('chat.delete')}
        footer={
          <>
            <Button data-autofocus onClick={() => setDeleting(null)}>
              {t('ui.cancel')}
            </Button>
            <Button variant="danger" onClick={() => deleting && void remove(deleting)}>
              {t('ui.delete')}
            </Button>
          </>
        }
      >
        {t('chat.confirmDelete', { title: deleting?.title || t('chat.untitled') })}
      </Modal>
    </div>
  )
}
