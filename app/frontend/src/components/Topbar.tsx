import { Moon, PanelLeftClose, PanelLeftOpen, Search, Sun } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { Theme } from '../hooks/useTheme'
import { LANGUAGES, setLanguage } from '../i18n'
import { ProtectionToggle } from './ProtectionToggle'
import { IconButton } from './ui/IconButton'

interface Props {
  title: string
  collapsed: boolean
  onToggleSidebar: () => void
  theme: Theme
  onToggleTheme: () => void
  onSearch?: () => void
}

/** Title of the screen and the controls that are the same on every screen. */
export function Topbar({ title, collapsed, onToggleSidebar, theme, onToggleTheme, onSearch }: Props) {
  const { t, i18n } = useTranslation()
  const sidebar = t(collapsed ? 'topbar.expand' : 'topbar.collapse')
  const themeLabel = t(theme === 'dark' ? 'theme.toLight' : 'theme.toDark')
  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border bg-surface/90 px-3">
      <IconButton
        icon={collapsed ? PanelLeftOpen : PanelLeftClose}
        label={sidebar}
        title={`${sidebar} (Ctrl+B)`}
        aria-expanded={!collapsed}
        aria-controls="sidebar"
        size="sm"
        onClick={onToggleSidebar}
      />
      <h1 className="min-w-0 flex-1 truncate text-lg font-semibold">{title}</h1>
      {onSearch && (
        <button
          type="button"
          onClick={onSearch}
          title={`${t('palette.title')} (Ctrl+K)`}
          aria-label={t('palette.title')}
          className="ui-interactive flex shrink-0 items-center gap-2 rounded-md border border-border px-2 py-1 text-xs text-muted hover:bg-surface-2 hover:text-text"
        >
          <Search aria-hidden size={14} />
          <span className="hidden xl:inline">{t('palette.open')}</span>
          <kbd className="hidden font-mono xl:inline">Ctrl+K</kbd>
        </button>
      )}
      <ProtectionToggle />
      <div role="group" aria-label={t('language.label')} className="flex rounded-md border border-border p-0.5">
        {LANGUAGES.map((lng) => {
          const current = i18n.language === lng
          return (
            <button
              key={lng}
              type="button"
              aria-pressed={current}
              title={t(`language.${lng}`)}
              onClick={() => setLanguage(lng)}
              className={`ui-interactive rounded-sm px-2 py-0.5 text-xs font-semibold ${
                current ? 'bg-accent text-accent-text' : 'text-muted hover:text-text'
              }`}
            >
              {lng.toUpperCase()}
            </button>
          )
        })}
      </div>
      <IconButton
        icon={theme === 'dark' ? Sun : Moon}
        label={themeLabel}
        title={themeLabel}
        size="sm"
        onClick={onToggleTheme}
      />
    </header>
  )
}
