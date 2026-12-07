import { Moon, ShieldCheck, Sun } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { Theme } from '../hooks/useTheme'
import type { ProviderStatus } from '../lib/api'
import { SCREENS, type ScreenId } from '../screens/registry'
import { ProtectionStatus } from './ProtectionStatus'
import { ProviderBadge } from './ProviderBadge'

interface Props {
  active: ScreenId
  provider: ProviderStatus | null
  theme: Theme
  onToggleTheme: () => void
}

/** Navigation. Effects are pure CSS (index.css: .sidebar-aurora, .nav-item, .brand-*). */
export function Sidebar({ active, provider, theme, onToggleTheme }: Props) {
  const { t } = useTranslation()
  return (
    <aside className="sidebar-aurora flex w-60 shrink-0 flex-col border-r border-border bg-surface/90">
      <div className="flex items-center gap-3 px-5 py-5">
        <span className="relative grid size-9 place-items-center">
          <span aria-hidden className="brand-halo" />
          <ShieldCheck aria-hidden className="relative text-accent" size={26} />
        </span>
        <div>
          <div className="brand-title text-lg font-bold leading-tight tracking-wide">
            {t('app.name')}
          </div>
          <div className="text-xs text-muted">{t('app.tagline')}</div>
        </div>
      </div>

      <nav aria-label="SPIA" className="flex-1 overflow-y-auto px-3">
        <ul className="space-y-1">
          {SCREENS.map(({ id, icon: Icon }, i) => {
            const current = id === active
            return (
              <li key={id} className="animate-fade-up" style={{ animationDelay: `${i * 40}ms` }}>
                <a
                  href={`#/${id}`}
                  aria-current={current ? 'page' : undefined}
                  className={`nav-item flex items-center gap-3 rounded-md px-3 py-2 text-sm ${
                    current ? 'font-semibold text-text' : 'text-muted hover:text-text'
                  }`}
                >
                  <Icon aria-hidden size={18} className={current ? 'text-accent' : undefined} />
                  {t(`nav.${id}`)}
                </a>
              </li>
            )
          })}
        </ul>
      </nav>

      <ProtectionStatus />
      <div className="space-y-2 border-t border-border px-5 py-4 text-sm">
        <div className="flex items-center justify-between gap-2">
          <span>Ollama</span>
          <ProviderBadge state={provider?.state ?? null} />
        </div>
        <button
          type="button"
          onClick={onToggleTheme}
          className="nav-item flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-muted hover:text-text"
        >
          {theme === 'dark' ? <Sun aria-hidden size={16} /> : <Moon aria-hidden size={16} />}
          {theme === 'dark' ? t('theme.toLight') : t('theme.toDark')}
        </button>
      </div>
    </aside>
  )
}
