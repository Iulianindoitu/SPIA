import { ChevronRight, CircleHelp, Download, type LucideIcon, ShieldAlert, ShieldCheck, ShieldHalf, ShieldOff, X } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'

import type { ProtectionStatus as Status } from '../lib/api'
import { canInstallS2, useProtection } from '../lib/protection'

type Shown = Status['level'] | 'unknown'

const LOOK: Record<Shown, { icon: LucideIcon; text: string; box: string }> = {
  protected: { icon: ShieldCheck, text: 'text-ok', box: 'border-ok/40 bg-ok/5' },
  reduced: { icon: ShieldHalf, text: 'text-warn', box: 'border-warn/60 bg-warn/10' },
  chat_unprotected: { icon: ShieldAlert, text: 'text-caution', box: 'border-caution/60 bg-caution/10' },
  off: { icon: ShieldOff, text: 'text-danger', box: 'danger-stripes border-danger/60' },
  unknown: { icon: CircleHelp, text: 'text-danger', box: 'border-danger/60 bg-danger/10' },
}

/** Sidebar: the worst protection level in force, in words; a click opens every detail. */
export function ProtectionStatus({ collapsed = false }: { collapsed?: boolean }) {
  const { t } = useTranslation()
  const { status, failed } = useProtection()
  const [open, setOpen] = useState(false)
  const panelId = useId()
  if (!status && !failed) return <div className="skeleton mx-3 mb-3 h-14 shrink-0" />
  const level: Shown = status?.level ?? 'unknown'
  const { icon: Icon, text, box } = LOOK[level]
  return (
    <div className={`mb-3 shrink-0 ${collapsed ? 'mx-2' : 'mx-3'}`}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        data-level={level}
        aria-label={collapsed ? t(`status.level_${level}`) : undefined}
        title={collapsed ? t(`status.level_${level}`) : undefined}
        onClick={() => setOpen((o) => !o)}
        className={`card-hover flex w-full items-center gap-3 rounded-lg border py-2.5 text-left text-xs ${collapsed ? 'justify-center' : 'px-3'} ${box}`}
      >
        <Icon aria-hidden size={22} className={`shrink-0 ${text}`} />
        {!collapsed && (
          <>
            <span className="min-w-0 flex-1">
              <span className={`block font-semibold ${text}`}>{t(`status.level_${level}`)}</span>
              <span className="block text-muted">{t(`status.short_${level}`)}</span>
            </span>
            <ChevronRight aria-hidden size={14} className="shrink-0 text-muted" />
          </>
        )}
      </button>
      {!collapsed && status && level === 'reduced' && canInstallS2(status) && (
        <a
          href="#/models"
          className="mt-1.5 flex items-center justify-center gap-1.5 rounded-md border border-warn/60 px-2 py-1 text-xs font-medium text-warn hover:bg-warn/10"
        >
          <Download aria-hidden size={12} />
          {t('status.installS2')}
        </a>
      )}
      {open && <Details collapsed={collapsed} id={panelId} status={status} onClose={() => setOpen(false)} />}
    </div>
  )
}

function Details({ id, status, collapsed, onClose }: { id: string; collapsed: boolean; status: Status | null; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    window.addEventListener('hashchange', onClose)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('hashchange', onClose)
    }
  }, [onClose])

  const until = status?.demo_until_utc
    ? new Date(status.demo_until_utc).toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' })
    : ''
  const rows = status && [
    {
      name: t('status.row_s2'),
      ok: status.s2_active,
      tone: 'text-warn',
      value: t(`classifier.state_${status.s2_state}`),
      action: canInstallS2(status) ? { href: '#/models', label: t('status.installS2') } : null,
    },
    {
      name: t('status.row_chat'),
      ok: status.chat_protected,
      tone: 'text-caution',
      value: t(status.chat_protected ? 'status.chatOn' : 'status.chatOff'),
      action: status.chat_protected ? null : { href: '#/chat', label: t('status.openChat') },
    },
    {
      name: t('status.row_agents'),
      ok: !status.demo_active,
      tone: 'text-danger',
      value: status.demo_active ? t('status.agentsOff', { until }) : t('status.agentsOn'),
      action: status.demo_active ? { href: '#/policies', label: t('demo.manage') } : null,
    },
  ]
  // In <body>: the sidebar clips its content.
  return createPortal(
    <div
      id={id}
      role="dialog"
      aria-label={t('status.details')}
      className={`card fixed bottom-4 z-(--z-dropdown) max-h-[calc(100vh-2rem)] w-80 overflow-y-auto p-4 text-sm ${collapsed ? 'left-20' : 'left-64'}`}
      style={{ boxShadow: 'var(--shadow-lg)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">{t('status.details')}</h2>
        <button type="button" onClick={onClose} aria-label={t('toast.close')} className="rounded p-1 text-muted hover:text-text">
          <X aria-hidden size={14} />
        </button>
      </div>
      {!rows && <p className="mt-2 text-xs text-danger">{t('status.unknownHelp')}</p>}
      {rows && (
        <ul className="mt-2 space-y-2.5 text-xs">
          {rows.map((r) => {
            const Icon = r.ok ? ShieldCheck : ShieldAlert
            return (
              <li key={r.name} className="flex gap-2">
                <Icon aria-hidden size={14} className={`mt-0.5 shrink-0 ${r.ok ? 'text-ok' : r.tone}`} />
                <div className="min-w-0">
                  <span className="font-medium">{r.name}: </span>
                  <span className={r.ok ? 'text-muted' : r.tone}>{r.value}</span>
                  {r.action && (
                    <a href={r.action.href} className="mt-0.5 block font-medium text-accent underline">
                      {r.action.label}
                    </a>
                  )}
                </div>
              </li>
            )
          })}
          <li className="border-t border-border pt-2 text-muted">
            {t('status.profile', { profile: t(`lab.profile_${status.profile}`) })} · {status.policy_version}
          </li>
        </ul>
      )}
    </div>,
    document.body,
  )
}
