import { ShieldCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { ProviderStatus } from '../lib/api'
import { SCREENS, type ScreenId } from '../screens/registry'
import { ProtectionStatus } from './ProtectionStatus'
import { ProviderPill } from './ProviderPill'
import { Tooltip } from './ui/Tooltip'

interface Props {
  active: ScreenId
  provider: ProviderStatus | null
  /** Icons only; the names move into tooltips. */
  collapsed: boolean
  /** Tool calls waiting for the administrator (stage 13): shown on the Approvals item. */
  pendingApprovals?: number
}

/** Navigation. Effects are pure CSS (index.css: .sidebar-aurora, .nav-item, .brand-*). */
export function Sidebar({ active, provider, collapsed, pendingApprovals = 0 }: Props) {
  const { t } = useTranslation()
  return (
    <aside
      id="sidebar"
      className={`sidebar-aurora flex min-h-0 flex-col border-r border-border bg-surface/90 transition-[width] duration-200 motion-reduce:transition-none ${
        collapsed ? 'w-16' : 'w-60'
      }`}
    >
      <div className={`flex items-center gap-3 py-5 ${collapsed ? 'justify-center' : 'px-5'}`}>
        <span className="relative grid size-9 place-items-center">
          <span aria-hidden className="brand-halo" />
          <ShieldCheck aria-hidden className="relative text-accent" size={26} />
        </span>
        {!collapsed && (
          <div className="whitespace-nowrap">
            <div className="brand-title text-lg font-bold leading-tight tracking-wide">{t('app.name')}</div>
            <div className="text-xs text-muted">{t('app.tagline')}</div>
          </div>
        )}
      </div>

      <nav aria-label="SPIA" className="flex-1 overflow-y-auto px-3">
        <ul className="space-y-1">
          {SCREENS.filter((s) => !s.hidden).map(({ id, icon: Icon }, i) => {
            const current = id === active
            const pending = id === 'approvals' ? pendingApprovals : 0
            return (
              <li key={id} className="animate-fade-up" style={{ animationDelay: `${i * 40}ms` }}>
                <WithName name={collapsed ? t(`nav.${id}`) : null}>
                  <a
                    href={`#/${id}`}
                    aria-current={current ? 'page' : undefined}
                    className={`nav-item flex items-center gap-3 rounded-md py-2 text-sm ${
                      collapsed ? 'w-10 justify-center' : 'px-3'
                    } ${current ? 'font-semibold text-text' : 'text-muted hover:text-text'}`}
                  >
                    <Icon aria-hidden size={18} className={`shrink-0 ${current ? 'text-accent' : ''}`} />
                    <span className={collapsed ? 'sr-only' : 'truncate'}>{t(`nav.${id}`)}</span>
                    {pending > 0 && (
                      <span
                        className={`pending-badge grid h-5 min-w-5 place-items-center rounded-full bg-danger px-1 text-xs font-semibold tabular-nums text-bg ${
                          collapsed ? 'absolute top-0 right-0' : 'ml-auto'
                        }`}
                        aria-label={t('approvals.pendingBadge', { count: pending })}
                      >
                        {pending}
                      </span>
                    )}
                  </a>
                </WithName>
              </li>
            )
          })}
        </ul>
      </nav>

      <ProtectionStatus collapsed={collapsed} />
      <div className={`flex border-t border-border py-3 ${collapsed ? 'justify-center' : 'px-4'}`}>
        <ProviderPill provider={provider} collapsed={collapsed} />
      </div>
    </aside>
  )
}

/** The name of a collapsed item, on hover or keyboard focus. */
function WithName({ name, children }: { name: string | null; children: ReactNode }) {
  if (name === null) return children
  return (
    <Tooltip side="right" text={name}>
      {children}
    </Tooltip>
  )
}
