import { Check, ShieldCheck, X } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ToolCallCard } from '../components/ToolCallCard'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { Modal } from '../components/ui/Modal'
import { Skeleton } from '../components/ui/Skeleton'
import { TabPanel, Tabs } from '../components/ui/Tabs'
import { usePolling } from '../hooks/usePolling'
import { ApiError, api, type CallState, type ToolCallView } from '../lib/api'
import { toast } from '../lib/toast'

const HISTORY: CallState[] = ['approved', 'rejected', 'expired', 'blocked', 'allowed']
const HISTORY_SHOWN = 30

const without = (all: ReadonlySet<string>, gone: string[]) => new Set([...all].filter((id) => !gone.includes(id)))

type Ask = { calls: ToolCallView[]; approve: boolean }

/** Approval queue (RF18, RF28). One call: approved in one click, rejected after a confirmation
 *  (RNF19: at most two actions). Several at once always ask first, and list what they are. */
export function ApprovalsScreen() {
  const { t } = useTranslation()
  const queue = usePolling(api.approvals, 2000, 'approvals')
  const history = usePolling(() => api.toolCalls(), 5000, 'log')
  const [tab, setTab] = useState<'pending' | 'history'>('pending')
  const [comments, setComments] = useState<Record<string, string>>({})
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [ask, setAsk] = useState<Ask | null>(null)
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [decided, setDecided] = useState(false)

  const pending = queue.data ?? []
  const past = (history.data ?? []).filter((c) => HISTORY.includes(c.state)).slice(0, HISTORY_SHOWN)
  // A picked call may have expired meanwhile: only what still waits counts.
  const selected = pending.filter((c) => picked.has(c.id))

  async function decide(calls: ToolCallView[], approve: boolean) {
    setAsk(null)
    const ids = calls.map((c) => c.id)
    setBusy((prev) => new Set([...prev, ...ids]))
    setError(null)
    const done: ToolCallView[] = []
    try {
      // One by one: each call keeps its own decision and its own event in the log.
      for (const call of calls) {
        await api.decide(call.id, approve, comments[call.id])
        done.push(call)
      }
    } catch (err) {
      const key = err instanceof ApiError && err.kind === 'generic' ? err.message : 'generic'
      setError(t([`approvals.error.${key.replaceAll('.', '_')}`, 'errors.generic']))
    } finally {
      const tone = approve ? 'warn' : 'ok'
      if (done.length === 1) toast(t(approve ? 'toast.approved' : 'toast.rejected', { tool: done[0]!.tool }), tone)
      else if (done.length) toast(t(approve ? 'toast.approvedMany' : 'toast.rejectedMany', { count: done.length }), tone)
      if (done.length) setDecided(true)
      // Only these calls: another one may be on its way, or picked for later.
      setPicked((prev) => without(prev, ids))
      setBusy((prev) => without(prev, ids))
      queue.refresh()
      history.refresh()
    }
  }

  const pick = (id: string, on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  return (
    <section className="mx-auto max-w-(--content-width) space-y-4 p-(--space-6)">
      <p className="text-sm text-muted">{t('approvals.intro')}</p>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <Tabs
        id="approvals"
        label={t('approvals.title')}
        value={tab}
        onChange={setTab}
        items={[
          { id: 'pending', label: t('approvals.tabPending', { count: pending.length }) },
          { id: 'history', label: t('approvals.history') },
        ]}
      />
      {tab === 'history' ? (
        <TabPanel id="approvals" tab="history">
          {history.data === null && !history.error ? (
            <Skeleton className="h-24" count={3} />
          ) : past.length === 0 ? (
            <p className="text-sm text-muted">{t('approvals.noHistory')}</p>
          ) : (
            <div className="space-y-3">
              {past.map((call) => (
                <ToolCallCard key={call.id} call={call} />
              ))}
            </div>
          )}
        </TabPanel>
      ) : (
        <TabPanel id="approvals" tab="pending">
          {queue.data === null && !queue.error ? (
            <Skeleton className="h-40" count={2} />
          ) : pending.length === 0 ? (
            <div className={`card ${decided ? 'all-done' : ''}`}>
              <EmptyState
                icon={ShieldCheck}
                title={t('approvals.empty')}
                message={t('approvals.emptyHint')}
                action={
                  <code className="rounded bg-surface-2 px-2 py-1 text-xs">
                    .venv\Scripts\python scripts\demo_agent.py careless
                  </code>
                }
              />
            </div>
          ) : (
            <div className="space-y-3">
              {pending.map((call) => (
                <ToolCallCard
                  key={call.id}
                  call={call}
                  select={
                    <input
                      type="checkbox"
                      checked={picked.has(call.id)}
                      onChange={(e) => pick(call.id, e.target.checked)}
                      aria-label={t('approvals.select', { tool: call.tool, agent: call.agent_id })}
                      className="size-4 accent-(--accent)"
                    />
                  }
                >
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={comments[call.id] ?? ''}
                      onChange={(e) => setComments((c) => ({ ...c, [call.id]: e.target.value }))}
                      placeholder={t('approvals.comment')}
                      aria-label={t('approvals.comment')}
                      maxLength={500}
                      className="min-w-0 flex-1 rounded-md border border-border bg-surface px-2 py-2 text-sm"
                    />
                    <Button variant="success" loading={busy.has(call.id)} onClick={() => void decide([call], true)}>
                      <Check aria-hidden size={14} />
                      {t('approvals.approve')}
                    </Button>
                    <Button variant="danger" disabled={busy.has(call.id)} onClick={() => setAsk({ calls: [call], approve: false })}>
                      <X aria-hidden size={14} />
                      {t('approvals.reject')}
                    </Button>
                  </div>
                </ToolCallCard>
              ))}
              {selected.length > 0 && (
                <div
                  role="toolbar"
                  aria-label={t('approvals.bulk')}
                  className="animate-fade-up card sticky bottom-3 z-10 flex flex-wrap items-center gap-2 px-4 py-3 shadow-[var(--shadow-lg)]"
                >
                  <span className="mr-auto text-sm font-medium">{t('approvals.selected', { count: selected.length })}</span>
                  {selected.length < pending.length && (
                    <Button variant="ghost" size="sm" onClick={() => setPicked(new Set(pending.map((c) => c.id)))}>
                      {t('approvals.selectAll')}
                    </Button>
                  )}
                  <Button variant="ghost" size="sm" onClick={() => setPicked(new Set())}>
                    {t('approvals.clear')}
                  </Button>
                  <Button variant="success" size="sm" disabled={busy.size > 0} onClick={() => setAsk({ calls: selected, approve: true })}>
                    {t('approvals.approveMany', { count: selected.length })}
                  </Button>
                  <Button variant="danger" size="sm" disabled={busy.size > 0} onClick={() => setAsk({ calls: selected, approve: false })}>
                    {t('approvals.rejectMany', { count: selected.length })}
                  </Button>
                </div>
              )}
            </div>
          )}
        </TabPanel>
      )}
      <Modal
        open={ask !== null}
        onClose={() => setAsk(null)}
        title={t(ask?.approve ? 'approvals.askApprove' : 'approvals.askReject', { count: ask?.calls.length ?? 0 })}
        footer={
          <>
            {/* Enter by mistake must never approve: only a refusal starts on its button. */}
            <Button data-autofocus={ask?.approve || undefined} onClick={() => setAsk(null)}>
              {t('ui.cancel')}
            </Button>
            <Button
              data-autofocus={!ask?.approve || undefined}
              data-confirm
              variant={ask?.approve ? 'success' : 'danger'}
              onClick={() => ask && void decide(ask.calls, ask.approve)}
            >
              {t(ask?.approve ? 'approvals.approve' : 'approvals.reject')}
            </Button>
          </>
        }
      >
        <p>{t(ask?.approve ? 'approvals.askApproveBody' : 'approvals.askRejectBody')}</p>
        <ul className="mt-3 max-h-60 space-y-1 overflow-y-auto text-xs">
          {ask?.calls.map((c) => (
            <li key={c.id}>
              <code className="font-semibold">{c.tool}</code> · {t('approvals.agent')}: <code>{c.agent_id}</code>
            </li>
          ))}
        </ul>
      </Modal>
    </section>
  )
}
