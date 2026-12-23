import { Bot, CircleAlert, Copy, RotateCcw } from 'lucide-react'
import { memo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { ChatMessage } from '../../lib/api'
import { toast } from '../../lib/toast'
import { AttachmentChip } from '../AttachmentChip'
import { DecisionCard, HighlightedText } from '../DecisionCard'
import { Markdown } from '../Markdown'
import { OverrideForm } from '../OverrideForm'
import { IconButton } from '../ui/IconButton'
import { errorText } from './errors'

/** A line of the application itself, not of the user or the model: centred, muted, italic. */
export function SystemNote({ children }: { children: ReactNode }) {
  return (
    <p role="note" className="mx-auto my-3 max-w-3xl text-center text-xs text-muted italic">
      {children}
    </p>
  )
}

/** Memoised: while an answer is written, every token changes only the last message. */
export const MessageItem = memo(function MessageItem({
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
              : 'bubble-user text-text'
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
          <div className="w-full">
            <SystemNote>{t('override.sent', { reason: m.override.reason })}</SystemNote>
          </div>
        )}
      </li>
    )
  }
  const copy = () =>
    navigator.clipboard.writeText(m.content).then(
      () => toast(t('chat.copied')),
      () => toast(t('chat.copyFailed'), 'warn'),
    )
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
        {m.content ? <Markdown text={m.content} streaming={m.status === 'streaming'} /> : null}
        {m.status === 'streaming' && !m.content && (
            <span aria-hidden className="typing">
              <span />
              <span />
              <span />
            </span>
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
        {m.status === 'complete' && m.content && (
          <div className="mt-1 flex items-center justify-end gap-1 text-[11px] text-muted">
            {m.tokens_out != null && seconds && t('chat.stats', { tokens: m.tokens_out, seconds })}
            <IconButton icon={Copy} label={t('chat.copy')} title={t('chat.copy')} size="sm" onClick={() => void copy()} />
          </div>
        )}
      </div>
    </li>
  )
})
