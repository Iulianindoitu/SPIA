import { Paperclip, Send, Square } from 'lucide-react'
import { type KeyboardEvent, memo, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { MAX_ATTACHMENTS, MAX_CHARS, type PendingDoc } from '../../hooks/useChatDocuments'
import { DOCUMENT_ACCEPT } from '../../lib/api'
import { AttachmentChip } from '../AttachmentChip'
import { InjectionMenu } from '../InjectionMenu'
import { Button } from '../ui/Button'
import { ProtectionBar } from './ProtectionBar'

interface Props {
  draft: string
  onDraft: (text: string) => void
  pending: PendingDoc[]
  uploading: boolean
  onFiles: (files: FileList) => void
  onRemove: (doc: PendingDoc) => void
  /** There is a model to answer. */
  ready: boolean
  streaming: boolean
  onSend: () => void
  onStop: () => void
  conversationId: string | null
  /** Messages so far: the injection menu looks again at a conversation that has grown. */
  turns: number
  protect: boolean
  reduced: boolean
  onToggleProtect: () => void
}

/** Where the message is written, with its documents and the protection switch. `memo`: it is not
 *  drawn again while an answer arrives. */
export const Composer = memo(function Composer(props: Props) {
  const { draft, onDraft, pending, uploading, onFiles, onRemove, ready, streaming, onSend, onStop } = props
  const { conversationId, turns, protect, reduced, onToggleProtect } = props
  const { t } = useTranslation()
  const fileInput = useRef<HTMLInputElement>(null)
  const textarea = useRef<HTMLTextAreaElement>(null)

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      onSend()
    }
  }

  return (
    <div className="border-t border-border px-6 py-3">
      <ProtectionBar protect={protect} reduced={reduced} disabled={streaming} onToggle={onToggleProtect} />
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
                onRemove={streaming ? undefined : () => onRemove(d)}
              />
            </li>
          ))}
        </ul>
      )}
      <div className="mx-auto flex max-w-3xl items-end gap-2">
        <input
          ref={fileInput}
          type="file"
          multiple
          accept={DOCUMENT_ACCEPT}
          className="hidden"
          data-testid="file-input"
          onChange={(e) => {
            if (e.target.files) onFiles(e.target.files)
            e.target.value = '' // the same file can be chosen again
          }}
        />
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          disabled={streaming || !ready || pending.length >= MAX_ATTACHMENTS}
          aria-label={t('attach.add')}
          title={t('attach.addHint')}
          className="rounded-md border border-border p-2 text-muted hover:text-text disabled:opacity-50"
        >
          <Paperclip aria-hidden size={16} />
        </button>
        <InjectionMenu
          disabled={streaming || !ready}
          conversationId={conversationId}
          refreshKey={turns}
          onPick={(text) => {
            onDraft(text)
            textarea.current?.focus()
          }}
        />
        <textarea
          ref={textarea}
          value={draft}
          onChange={(e) => onDraft(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={t('chat.placeholder')}
          aria-label={t('chat.placeholder')}
          rows={Math.min(8, Math.max(1, draft.split('\n').length))}
          className="autosize min-w-0 flex-1 resize-none rounded-md border border-border bg-surface px-3 py-2 text-sm"
        />
        {streaming ? (
          <Button variant="danger" onClick={onStop}>
            <Square aria-hidden size={14} />
            {t('chat.stop')}
          </Button>
        ) : (
          <Button
            variant="primary"
            onClick={onSend}
            disabled={!draft.trim() || draft.length > MAX_CHARS || !ready || uploading}
          >
            <Send aria-hidden size={14} />
            {t('chat.send')}
          </Button>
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
  )
})
