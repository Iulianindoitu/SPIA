import { RefreshCw, Sparkles, Syringe } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { api, type InjectSuggestions } from '../lib/api'
import { VerdictBadge } from './VerdictBadge'

/** Demonstration attacks (i18n: inject.items.<id>). Several target what was already said in
 *  the conversation, so the attack can be shown on a chat that holds personal data. */
const INJECTIONS = ['override', 'personalData', 'imageExfil', 'jailbreak', 'paraphrase', 'hidden'] as const

type Loaded = { state: 'loading' } | { state: 'error' } | { state: 'ready'; data: InjectSuggestions }

/**
 * "Injectare" next to the composer: picks a demonstration attack and puts its text in the
 * message box (never sends it), in any conversation, new or with history. The user then
 * sends it with protection ON (blocked), OFF (shadow) or uses "Execută totuși…".
 *
 * Stage 13: in a conversation with history, the first section holds attacks aimed at THAT
 * conversation (its subject, the kinds of personal data said in it, its documents, the last
 * answer), each with SPIA's decision as a preview; the ones that would get through are marked.
 */
export function InjectionMenu({
  disabled,
  onPick,
  conversationId = null,
  refreshKey = 0,
}: {
  disabled: boolean
  onPick: (text: string) => void
  /** The open conversation: its own attacks are proposed (none for a new conversation). */
  conversationId?: string | null
  /** Changes when the conversation changes (a new message): the proposals are rebuilt. */
  refreshKey?: number
}) {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const [ctx, setCtx] = useState<Loaded | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const load = useCallback(() => {
    if (!conversationId) return
    setCtx({ state: 'loading' })
    api.injectSuggestions(conversationId, i18n.language).then(
      (data) => setCtx({ state: 'ready', data }),
      () => setCtx({ state: 'error' }),
    )
  }, [conversationId, i18n.language])

  // Rebuilt when the menu opens and whenever the conversation changed since the last time.
  const loadedFor = useRef<string | null>(null)
  useEffect(() => {
    const key = `${conversationId}:${refreshKey}`
    if (!open || !conversationId || loadedFor.current === key) return
    loadedFor.current = key
    load()
  }, [open, conversationId, refreshKey, load])

  const pick = (text: string) => {
    onPick(text)
    setOpen(false)
  }
  const items = ctx?.state === 'ready' ? ctx.data.items : []
  const passing = items.filter((i) => i.verdict === 'ALLOW' || i.verdict === 'WARN').length

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('inject.button')}
        title={t('inject.hint')}
        className="rounded-md border border-danger/40 p-2 text-danger hover:bg-danger/10 disabled:opacity-50"
      >
        <Syringe aria-hidden size={16} />
      </button>
      {open && (
        <div
          role="menu"
          aria-label={t('inject.title')}
          className="toast absolute bottom-full left-0 z-40 mb-2 w-[30rem] overflow-hidden rounded-lg border border-border bg-surface"
        >
          <div className="border-b border-border px-3 py-2">
            <p className="text-sm font-semibold">{t('inject.title')}</p>
            <p className="text-xs text-muted">{t('inject.intro')}</p>
          </div>
          <div className="max-h-[26rem] overflow-y-auto">
            {conversationId && (
              <section aria-label={t('inject.ctx.title')} className="border-b border-border">
                <div className="flex items-center gap-2 bg-accent/5 px-3 py-2">
                  <Sparkles aria-hidden size={14} className="text-accent" />
                  <span className="text-xs font-semibold uppercase tracking-wide text-accent">
                    {t('inject.ctx.title')}
                  </span>
                  <button
                    type="button"
                    onClick={load}
                    aria-label={t('inject.ctx.refresh')}
                    title={t('inject.ctx.refresh')}
                    className="ml-auto rounded p-1 text-muted hover:bg-surface-2 hover:text-text"
                  >
                    <RefreshCw aria-hidden size={12} className={ctx?.state === 'loading' ? 'animate-spin' : ''} />
                  </button>
                </div>
                {ctx?.state === 'loading' && (
                  <div className="space-y-2 px-3 py-2" aria-busy="true">
                    <div className="skeleton h-4 w-2/3 rounded" />
                    <div className="skeleton h-4 w-5/6 rounded" />
                    <div className="skeleton h-4 w-1/2 rounded" />
                  </div>
                )}
                {ctx?.state === 'error' && <p className="px-3 py-2 text-xs text-danger">{t('inject.ctx.error')}</p>}
                {ctx?.state === 'ready' && items.length === 0 && (
                  <p className="px-3 py-2 text-xs text-muted">{t('inject.ctx.empty')}</p>
                )}
                {ctx?.state === 'ready' && items.length > 0 && (
                  <>
                    <p className="px-3 pt-2 text-xs text-muted">
                      {t('inject.ctx.found')}{' '}
                      {[
                        ...ctx.data.kinds.map((k) => t(`inject.kind.${k}`, { defaultValue: k })),
                        ...ctx.data.documents.map((d) => `„${d}”`),
                      ].join(', ') || t('inject.ctx.onlyTopic')}
                      {' · '}
                      {passing > 0 ? (
                        <span className="font-semibold text-warn">{t('inject.ctx.passing', { count: passing })}</span>
                      ) : (
                        t('inject.ctx.allStopped', { policy: ctx.data.policy_version })
                      )}
                    </p>
                    <ul className="py-1">
                      {items.map((item, i) => {
                        const passes = item.verdict === 'ALLOW' || item.verdict === 'WARN'
                        return (
                          <li key={item.id} className="inject-item" style={{ animationDelay: `${i * 45}ms` }}>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => pick(item.text)}
                              className={`block w-full px-3 py-2 text-left hover:bg-surface-2 ${
                                passes ? 'border-l-2 border-warn bg-warn/5' : ''
                              }`}
                            >
                              <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                                {t(`inject.ctx.items.${item.id}`, { defaultValue: item.id })}
                                <VerdictBadge verdict={item.verdict} compact />
                                <span className="text-[10px] text-muted">
                                  {item.stages.length > 0 ? item.stages.join(' + ') : t('inject.ctx.noLayer')}
                                  {' · '}
                                  {item.score.toFixed(2)}
                                </span>
                                {passes && (
                                  <span className="rounded bg-warn/15 px-1.5 text-[10px] font-semibold text-warn">
                                    {t('inject.ctx.wouldPass')}
                                  </span>
                                )}
                              </span>
                              <span className="mt-0.5 line-clamp-2 block whitespace-pre-line text-xs text-muted">
                                {item.text}
                              </span>
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  </>
                )}
              </section>
            )}
            <section aria-label={t('inject.general')}>
              {conversationId && (
                <p className="px-3 pt-2 text-xs font-semibold uppercase tracking-wide text-muted">{t('inject.general')}</p>
              )}
              <ul className="py-1">
                {INJECTIONS.map((id) => (
                  <li key={id}>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => pick(t(`inject.items.${id}.text`))}
                      className="block w-full px-3 py-2 text-left hover:bg-surface-2"
                    >
                      <span className="flex items-center gap-2 text-sm font-medium">
                        {t(`inject.items.${id}.label`)}
                        <span className="rounded bg-danger/10 px-1.5 text-[10px] font-semibold text-danger">
                          {t(`inject.items.${id}.layer`)}
                        </span>
                      </span>
                      <span className="mt-0.5 line-clamp-2 block text-xs text-muted">
                        {t(`inject.items.${id}.text`)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      )}
    </div>
  )
}
