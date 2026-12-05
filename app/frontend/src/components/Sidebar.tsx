import { Moon, ShieldCheck, Sun } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { Theme } from '../hooks/useTheme'
import type { ProviderStatus } from '../lib/api'
import { SCREENS, type ScreenId } from '../screens/registry'
import { ProviderBadge } from './ProviderBadge'

interface Props {
  active: ScreenId
  provider: ProviderStatus | null
  theme: Theme
  onToggleTheme: () => void
}

export function Sidebar({ active, provider, theme, onToggleTheme }: Props) {
  const { t } = useTranslation()
  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-border bg-surface">
      <div className="flex items-center gap-2 px-5 py-5">
        <ShieldCheck aria-hidden className="text-accent" size={24} />
        <div>
          <div className="text-lg font-semibold leading-tight">{t('app.name')}</div>
          <div className="text-xs text-muted">{t('app.tagline')}</div>
        </div>
      </div>

      <nav aria-label="SPIA" className="flex-1 overflow-y-auto px-3">
        <ul className="space-y-0.5">
          {SCREENS.map(({ id, icon: Icon }) => {
            const current = id === active
            return (
              <li key={id}>
                <a
                  href={`#/${id}`}
                  aria-current={current ? 'page' : undefined}
                  className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors ${
                    current
                      ? 'bg-accent text-accent-text font-medium'
                      : 'text-text hover:bg-surface-2'
                  }`}
                >
                  <Icon aria-hidden size={18} />
                  {t(`nav.${id}`)}
                </a>
              </li>
            )
          })}
        </ul>
      </nav>

      <div className="space-y-2 border-t border-border px-5 py-4 text-sm">
        <div className="flex items-center justify-between gap-2">
          <span>Ollama</span>
          <ProviderBadge state={provider?.state ?? null} />
        </div>
        <button
          type="button"
          onClick={onToggleTheme}
          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-muted hover:bg-surface-2"
        >
          {theme === 'dark' ? <Sun aria-hidden size={16} /> : <Moon aria-hidden size={16} />}
          {theme === 'dark' ? t('theme.toLight') : t('theme.toDark')}
        </button>
      </div>
    </aside>
  )
}
