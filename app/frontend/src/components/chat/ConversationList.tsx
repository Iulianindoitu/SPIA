import { Plus, Trash2 } from 'lucide-react'
import { memo } from 'react'
import { useTranslation } from 'react-i18next'

import type { Conversation } from '../../lib/api'
import { Skeleton } from '../ui/Skeleton'

interface Props {
  conversations: Conversation[]
  activeId: string | null
  loading: boolean
  busy: boolean
  /** null = a new conversation. */
  onSelect: (id: string | null) => void
  onDelete: (conversation: Conversation) => void
}

/** The conversations, the latest first. `memo`: it is not drawn again while an answer arrives. */
export const ConversationList = memo(function ConversationList(props: Props) {
  const { conversations, activeId, loading, busy, onSelect, onDelete } = props
  const { t } = useTranslation()
  return (
    <aside className="flex w-44 shrink-0 flex-col min-[1100px]:w-64 border-r border-border bg-surface">
      <div className="p-3">
        <button
          type="button"
          onClick={() => onSelect(null)}
          disabled={busy}
          className="btn-shine flex w-full items-center justify-center gap-2 rounded-md px-2 py-2 text-sm font-medium whitespace-nowrap text-accent-text disabled:opacity-60"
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
          <li className="px-2 py-1 text-sm text-muted">
            {loading ? <Skeleton className="h-6" count={3} /> : t('chat.empty')}
          </li>
        )}
        {conversations.map((c) => (
          <li key={c.id} className="group flex items-center">
            <button
              type="button"
              onClick={() => onSelect(c.id)}
              aria-current={c.id === activeId ? 'true' : undefined}
              className={`nav-item flex-1 truncate rounded-md px-2 py-1.5 text-left text-sm ${
                c.id === activeId ? 'font-medium' : 'text-muted hover:text-text'
              }`}
            >
              {c.title || t('chat.untitled')}
            </button>
            <button
              type="button"
              onClick={() => onDelete(c)}
              aria-label={t('chat.delete')}
              title={t('chat.delete')}
              className="rounded p-1 text-muted opacity-0 hover:text-danger focus-visible:opacity-100 group-hover:opacity-100"
            >
              <Trash2 aria-hidden size={14} />
            </button>
          </li>
        ))}
      </ul>
    </aside>
  )
})
