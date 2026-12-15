import { Check, PauseCircle, ShieldCheck, X } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ToolCallCard } from '../components/ToolCallCard'
import { usePolling } from '../hooks/usePolling'
import { ApiError, api, type CallState, type ToolCallView } from '../lib/api'
import { toast } from '../lib/toast'

const HISTORY: CallState[] = ['approved', 'rejected', 'expired', 'blocked', 'allowed']

/** Approval queue (RF18, RF28): suspended tool calls, approved or rejected in one click
 *  (RNF19: at most two actions, including the optional comment). */
export function ApprovalsScreen() {
  const { t } = useTranslation()
  const queue = usePolling(api.approvals, 2000)
  const history = usePolling(() => api.toolCalls(), 5000)
  const [comments, setComments] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function decide(call: ToolCallView, approve: boolean) {
    setBusy(call.id)
    setError(null)
    try {
      await api.decide(call.id, approve, comments[call.id])
      toast(t(approve ? 'toast.approved' : 'toast.rejected', { tool: call.tool }), approve ? 'warn' : 'ok')
    } catch (err) {
      const key = err instanceof ApiError && err.kind === 'generic' ? err.message : 'generic'
      setError(t([`approvals.error.${key.replaceAll('.', '_')}`, 'errors.generic']))
    } finally {
      setBusy(null)
      queue.refresh()
      history.refresh()
    }
  }

  const pending = queue.data ?? []
  const past = (history.data ?? []).filter((c) => HISTORY.includes(c.state)).slice(0, 30)
  return (
    <section className="mx-auto max-w-5xl space-y-6 p-8">
      <header>
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <PauseCircle aria-hidden size={22} />
          {t('approvals.title')}
          {pending.length > 0 && (
            <span className="rounded-full bg-warn/20 px-2 py-0.5 text-sm text-warn">{pending.length}</span>
          )}
        </h1>
        <p className="mt-1 text-sm text-muted">{t('approvals.intro')}</p>
      </header>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {pending.length === 0 ? (
        <div className="card flex items-center gap-4 p-5">
          <span aria-hidden className="empty-shield grid size-11 shrink-0 place-items-center rounded-full bg-ok/10 text-ok">
            <ShieldCheck size={22} />
          </span>
          <div className="text-sm">
            <p className="font-medium">{t('approvals.empty')}</p>
            <p className="mt-1 text-muted">{t('approvals.emptyHint')}</p>
            <code className="mt-2 inline-block rounded bg-surface-2 px-2 py-1 text-xs">
              .venv\Scripts\python scripts\demo_agent.py careless
            </code>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {pending.map((call) => (
            <ToolCallCard key={call.id} call={call}>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={comments[call.id] ?? ''}
                  onChange={(e) => setComments((c) => ({ ...c, [call.id]: e.target.value }))}
                  placeholder={t('approvals.comment')}
                  aria-label={t('approvals.comment')}
                  maxLength={500}
                  className="min-w-0 flex-1 rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
                />
                <button
                  type="button"
                  disabled={busy === call.id}
                  onClick={() => void decide(call, true)}
                  className="inline-flex items-center gap-1 rounded-md border border-ok/50 bg-ok/10 px-3 py-1.5 text-sm font-medium text-ok hover:bg-ok/20 disabled:opacity-50"
                >
                  <Check aria-hidden size={14} />
                  {t('approvals.approve')}
                </button>
                <button
                  type="button"
                  disabled={busy === call.id}
                  onClick={() => void decide(call, false)}
                  className="inline-flex items-center gap-1 rounded-md border border-danger/50 bg-danger/10 px-3 py-1.5 text-sm font-medium text-danger hover:bg-danger/20 disabled:opacity-50"
                >
                  <X aria-hidden size={14} />
                  {t('approvals.reject')}
                </button>
              </div>
            </ToolCallCard>
          ))}
        </div>
      )}
      <div className="space-y-3">
        <h2 className="text-lg font-semibold">{t('approvals.history')}</h2>
        {past.length === 0 ? (
          <p className="text-sm text-muted">{t('approvals.noHistory')}</p>
        ) : (
          past.map((call) => <ToolCallCard key={call.id} call={call} />)
        )}
      </div>
    </section>
  )
}
