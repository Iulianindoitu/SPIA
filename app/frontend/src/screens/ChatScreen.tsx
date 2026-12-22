import {
  ArrowDown,
  BookOpen,
  Bot,
  CircleAlert,
  EyeOff,
  Paperclip,
  Plus,
  RotateCcw,
  Send,
  Shield,
  ShieldAlert,
  ShieldHalf,
  ShieldOff,
  Square,
  Trash2,
} from 'lucide-react'
import { type DragEvent, type KeyboardEvent, type UIEvent, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { AttachmentChip } from '../components/AttachmentChip'
import { DecisionCard, HighlightedText } from '../components/DecisionCard'
import { InjectionMenu } from '../components/InjectionMenu'
import { Markdown } from '../components/Markdown'
import { OverrideForm } from '../components/OverrideForm'
import {
  api,
  ApiError,
  type Attachment,
  type ChatEvent,
  type ChatMessage,
  type Conversation,
  DOCUMENT_ACCEPT,
  streamMessage,
  streamOverride,
  streamRetry,
  uploadAttachment,
} from '../lib/api'
import { canInstallS2, setChatProtection, useProtection } from '../lib/protection'
import { toast } from '../lib/toast'

const MAX_CHARS = 20_000 // RF40
const MAX_FILE_BYTES = 100 * 1024 * 1024 // SPIA_DOC_MAX_BYTES default; the server re-checks
const MAX_ATTACHMENTS = 10
const NEAR_END_PX = 80 // this close to the end counts as "at the end"

/** A document chosen in the composer: uploading, analysed (attachment) or refused (error). */
interface PendingDoc {
  key: string
  name: string
  size: number
  attachment?: Attachment
  errorKey?: string
}

const ERROR_TEXT: Record<string, string> = {
  'provider.unreachable': 'provider.unreachableHelp',
  'provider.timeout': 'provider.timeoutHelp',
  'provider.bad_response': 'provider.badResponseHelp',
  'provider.model_not_found': 'provider.modelNotFoundHelp',
  'chat.busy': 'errors.busy',
  'input.invalid': 'errors.invalidInput',
  'attachment.not_found': 'attach.error.not_found',
  'output.blocked': 'chat.outputBlocked',
  'retry.not_allowed': 'chat.retryNotAllowed',
  'override.expired': 'override.error.expired',
  'override.used': 'override.error.used',
  'override.not_latest': 'override.error.notLatest',
  'override.not_blocked': 'override.error.notBlocked',
  'override.not_allowed': 'override.error.notAllowed',
  'override.content_changed': 'override.error.contentChanged',
  'override.confirm_required': 'override.error.confirmRequired',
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
  // Protection ON/OFF (CM-03). OFF = shadow mode, for this session only: the service keeps it
  // in memory, so every start is ON. Unknown = ON.
  const { status: protection } = useProtection()
  const protect = protection?.chat_protected ?? true
  const reduced = protection !== null && !protection.s2_active
  const toggleProtect = async () => {
    if (!(await setChatProtection(!protect))) setError('errors.generic')
  }
  const [pending, setPending] = useState<PendingDoc[]>([])
  const [dragging, setDragging] = useState(false)
  // "Reading the whole document: part 2 of 5" while a long document is summarised.
  const [reading, setReading] = useState<{ name: string; current: number; total: number } | null>(
    null,
  )
  const [notice, setNotice] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  // Documents sent with the message being streamed, shown on the user's bubble at once.
  const sentDocsRef = useRef<Attachment[]>([])
  const creatingRef = useRef<Promise<string> | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  // A conversation created by `send` is already being filled by the stream: loading its
  // (still incomplete) history from the server would overwrite the live messages.
  const skipLoadRef = useRef<string | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  // The view follows the answer only while the reader is at the end of the conversation.
  const followRef = useRef(true)
  const [away, setAway] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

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

  useEffect(() => () => abortRef.current?.abort(), [])

  const discardPending = () => {
    for (const doc of pending) {
      if (doc.attachment) {
        void api.deleteAttachment(doc.attachment.conversation_id, doc.attachment.id).catch(() => {})
      }
    }
    setPending([])
  }

  const selectConversation = (id: string | null) => {
    if (streaming) return
    setError(null)
    if (id !== activeId) {
      discardPending()
      follow()
    }
    creatingRef.current = null
    if (id === null) setMessages([])
    setActiveId(id)
  }

  /** The active conversation, created on first use (first message or first document). */
  const ensureConversation = (): Promise<string> => {
    if (activeId) return Promise.resolve(activeId)
    // Two quick actions (drop two files, or a file then Send) must share one conversation.
    creatingRef.current ??= api.createConversation(currentModel).then((conv) => {
      skipLoadRef.current = conv.id
      setConversations((prev) => [conv, ...prev])
      setActiveId(conv.id)
      setMessages([])
      return conv.id
    })
    const creating = creatingRef.current
    creating.catch(() => {
      creatingRef.current = null
    })
    return creating
  }

  const addFiles = async (files: FileList | File[]) => {
    const list = Array.from(files).slice(0, Math.max(0, MAX_ATTACHMENTS - pending.length))
    if (list.length === 0 || !currentModel) return
    setError(null)
    let convId: string
    try {
      convId = await ensureConversation()
    } catch {
      setError('errors.generic')
      return
    }
    const fresh = list.map((file) => ({
      key: `${file.name}-${file.size}-${Math.random().toString(36).slice(2)}`,
      name: file.name,
      size: file.size,
      errorKey: file.size > MAX_FILE_BYTES ? 'document.too_large' : undefined,
    }))
    setPending((prev) => [...prev, ...fresh])
    await Promise.all(
      list.map(async (file, i) => {
        const doc = fresh[i]!
        if (doc.errorKey) return
        let update: Partial<PendingDoc>
        try {
          update = { attachment: await uploadAttachment(convId, file, protect) }
        } catch (err) {
          update = { errorKey: err instanceof ApiError ? err.message : 'document.failed' }
        }
        setPending((prev) => prev.map((d) => (d.key === doc.key ? { ...d, ...update } : d)))
      }),
    )
  }

  const removePending = (doc: PendingDoc) => {
    setPending((prev) => prev.filter((d) => d.key !== doc.key))
    if (doc.attachment) {
      void api.deleteAttachment(doc.attachment.conversation_id, doc.attachment.id).catch(() => {})
    }
  }

  const uploading = pending.some((d) => !d.attachment && !d.errorKey)

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setDragging(false)
    if (!streaming && e.dataTransfer.files.length > 0) void addFiles(e.dataTransfer.files)
  }

  const onEvent = (ev: ChatEvent) => {
    switch (ev.type) {
      case 'user_message':
        setMessages((prev) => [...prev, { ...ev.message, attachments: sentDocsRef.current }])
        break
      case 'assistant':
        setReading(null)
        setMessages((prev) => [...prev, ev.message])
        break
      case 'progress':
        if (ev.key === 'document.reading') setReading(ev)
        else if (ev.key === 'document.read_failed') {
          setReading(null)
          setNotice(t('chat.readFailed', { name: ev.name }))
        } else setReading(null)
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
        if (ev.message) {
          const blocked = ev.message
          setMessages((prev) =>
            prev.map((m) => (m.id === blocked.id ? { ...m, status: 'blocked' } : m)),
          )
        }
        break
      case 'overridden': {
        const { message: sent, override } = ev
        setMessages((prev) =>
          prev.map((m) => (m.id === sent.id ? { ...m, status: sent.status, override } : m)),
        )
        toast(t('toast.overrideSent'), 'warn')
        break
      }
      case 'retry':
        setMessages((prev) => prev.filter((m) => m.id !== ev.removed))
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
    if (!content.trim() || content.length > MAX_CHARS || streaming || uploading || !currentModel)
      return
    setError(null)
    setNotice(null)
    setStreaming(true)
    const controller = new AbortController()
    abortRef.current = controller
    follow() // the user's own message is always shown
    const docs = pending.flatMap((d) => (d.attachment ? [d.attachment] : []))
    try {
      const convId = await ensureConversation()
      setDraft('')
      setPending([])
      sentDocsRef.current = docs
      await streamMessage(
        convId,
        content,
        onEvent,
        controller.signal,
        protect,
        docs.map((d) => d.id),
      )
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
      setReading(null)
      setStreaming(false)
      void reloadConversations()
    }
  }

  /** Stage 13: ask the model again when the last answer failed (timeout) or was stopped. */
  const retryAnswer = async () => {
    if (streaming || !activeId) return
    setError(null)
    setNotice(null)
    setStreaming(true)
    const controller = new AbortController()
    abortRef.current = controller
    try {
      await streamRetry(activeId, onEvent, controller.signal)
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
    }
  }

  /** CM-10: the administrator sends the last, blocked message anyway (once). */
  const overrideSend = async (message: ChatMessage, reason: string, confirm: string) => {
    if (streaming) return
    setError(null)
    setNotice(null)
    setStreaming(true)
    const controller = new AbortController()
    abortRef.current = controller
    try {
      await streamOverride(message, reason, confirm, onEvent, controller.signal)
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
      <aside className="flex w-44 shrink-0 flex-col min-[1100px]:w-64 border-r border-border bg-surface">
        <div className="p-3">
          <button
            type="button"
            onClick={() => selectConversation(null)}
            disabled={streaming}
            className="btn-shine flex w-full items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-accent-text disabled:opacity-60"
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
                className={`nav-item flex-1 truncate rounded-md px-2 py-1.5 text-left text-sm ${
                  c.id === activeId ? 'font-medium' : 'text-muted hover:text-text'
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
        <header className="flex items-center justify-between gap-4 border-b border-border bg-surface/80 px-6 py-3 backdrop-blur">
          <h2 className="truncate text-base font-semibold">
            {active?.title || t('chat.newConversation')}
          </h2>
          <button
            type="button"
            role="switch"
            aria-checked={protect}
            aria-label={t('protection.toggle')}
            onClick={() => void toggleProtect()}
            disabled={streaming}
            className={`ml-auto inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
              !protect
                ? 'protect-off border-caution/60 text-caution'
                : reduced
                  ? 'border-warn/60 bg-warn/10 text-warn'
                  : 'protect-on border-ok/50 bg-ok/10 text-ok'
            }`}
          >
            {!protect ? (
              <ShieldOff aria-hidden size={14} />
            ) : reduced ? (
              <ShieldHalf aria-hidden size={14} />
            ) : (
              <Shield aria-hidden size={14} />
            )}
            {t('protection.label')}: {t(!protect ? 'protection.off' : reduced ? 'protection.onReduced' : 'protection.on')}
          </button>
          <label className="flex items-center gap-2 text-sm">
            <span className="sr-only text-muted min-[1100px]:not-sr-only">{t('chat.model')}</span>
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
          {messages.length === 0 && !streaming && (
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
          {notice && (
            <p role="status" className="mx-auto mt-3 max-w-3xl text-xs text-warn">
              {notice}
            </p>
          )}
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

        <div
          className={`border-t px-6 py-3 ${dragging ? 'border-accent bg-accent/5' : 'border-border'}`}
          onDragOver={(e) => {
            e.preventDefault()
            if (!streaming) setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          {pending.length > 0 && (
            <ul className="mx-auto mb-2 grid max-w-3xl gap-1.5" aria-label={t('attach.list')}>
              {pending.map((d) => (
                <li key={d.key}>
                  <AttachmentChip
                    name={d.name}
                    sizeBytes={d.size}
                    pages={d.attachment?.pages}
                    truncated={d.attachment?.truncated}
                    longDocument={d.attachment?.long_document}
                    hasSummary={d.attachment?.has_summary}
                    analysis={d.attachment?.analysis}
                    uploading={!d.attachment && !d.errorKey}
                    errorKey={d.errorKey}
                    onRemove={streaming ? undefined : () => removePending(d)}
                  />
                </li>
              ))}
            </ul>
          )}
          {dragging && (
            <p className="mx-auto mb-2 max-w-3xl text-center text-xs text-accent">
              {t('attach.drop')}
            </p>
          )}
          <div className="mx-auto flex max-w-3xl items-end gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={DOCUMENT_ACCEPT}
              className="hidden"
              data-testid="file-input"
              onChange={(e) => {
                if (e.target.files) void addFiles(e.target.files)
                e.target.value = '' // the same file can be chosen again
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={streaming || !currentModel || pending.length >= MAX_ATTACHMENTS}
              aria-label={t('attach.add')}
              title={t('attach.addHint')}
              className="rounded-md border border-border p-2 text-muted hover:text-text disabled:opacity-50"
            >
              <Paperclip aria-hidden size={16} />
            </button>
            <InjectionMenu
              disabled={streaming || !currentModel}
              conversationId={activeId}
              refreshKey={messages.length}
              onPick={(text) => {
                setDraft(text)
                textareaRef.current?.focus()
              }}
            />
            <textarea
              ref={textareaRef}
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
                disabled={!draft.trim() || draft.length > MAX_CHARS || !currentModel || uploading}
                className="btn-shine inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium text-accent-text disabled:opacity-50"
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

function MessageItem({
  message: m,
  onOverride,
  onRetry,
  busy = false,
}: {
  message: ChatMessage
  onOverride?: (reason: string, confirm: string) => Promise<void>
  onRetry?: () => void
  busy?: boolean
}) {
  const { t } = useTranslation()
  if (m.role === 'user') {
    return (
      <li className="animate-fade-up flex flex-col items-end">
        {m.attachments && m.attachments.length > 0 && (
          <ul className="mb-1 grid w-full max-w-[85%] gap-1" aria-label={t('attach.list')}>
            {m.attachments.map((a) => (
              <li key={a.id}>
                <AttachmentChip
                  name={a.filename}
                  sizeBytes={a.size_bytes}
                  pages={a.pages}
                  truncated={a.truncated}
                  longDocument={a.long_document}
                  hasSummary={a.has_summary}
                  analysis={a.analysis}
                />
              </li>
            ))}
          </ul>
        )}
        <div
          className={`max-w-[85%] whitespace-pre-wrap rounded-lg px-4 py-2 text-sm [overflow-wrap:anywhere] ${
            m.status === 'blocked'
              ? 'bubble-blocked border border-danger/50 text-text line-through decoration-danger/40'
              : 'bubble-user text-accent-text'
          }`}
        >
          <span className="sr-only">{t('chat.you')}: </span>
          <HighlightedText text={m.content} analysis={m.analysis} />
        </div>
        {m.analysis && (
          <div className="w-full max-w-[85%]">
            <DecisionCard analysis={m.analysis} blocked={m.status === 'blocked'} />
            {onOverride && (
              <OverrideForm score={m.analysis.score} disabled={busy} onSubmit={onOverride} />
            )}
          </div>
        )}
        {m.override?.used_utc && (
          <p className="mt-1 flex w-full max-w-[85%] items-center gap-1.5 text-xs font-medium text-warn">
            <ShieldAlert aria-hidden size={12} />
            {t('override.sent', { reason: m.override.reason })}
          </p>
        )}
      </li>
    )
  }
  const seconds = m.duration_ms != null ? (m.duration_ms / 1000).toFixed(1) : null
  return (
    <li className="animate-fade-up flex items-start gap-2">
      <span
        aria-hidden
        className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full border border-border bg-surface text-accent shadow-sm"
      >
        <Bot size={15} />
      </span>
      <div className="bubble-assistant max-w-[85%] rounded-lg border border-border bg-surface px-4 py-2 text-sm [overflow-wrap:anywhere]">
        <span className="sr-only">{t('chat.assistant')}: </span>
        {m.content ? <Markdown text={m.content} /> : null}
        {m.status === 'streaming' &&
          (m.content ? (
            <span aria-hidden className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-muted align-middle" />
          ) : (
            <span aria-hidden className="typing">
              <span />
              <span />
              <span />
            </span>
          ))}
        {m.status === 'interrupted' && (
          <p className="mt-1 text-xs italic text-muted">{t('chat.interrupted')}</p>
        )}
        {m.status === 'error' && (
          <p className="mt-1 flex items-center gap-1 text-xs text-danger">
            <CircleAlert aria-hidden size={12} />
            {t(errorText(m.error_key))}
          </p>
        )}
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            disabled={busy}
            className="retry-btn mt-2 inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs font-medium hover:bg-surface-2 disabled:opacity-50"
          >
            <RotateCcw aria-hidden size={12} />
            {t('chat.retry')}
          </button>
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
