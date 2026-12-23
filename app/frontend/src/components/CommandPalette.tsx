import { Command } from 'cmdk'
import {
  ClipboardList,
  Download,
  FlaskConical,
  Keyboard,
  Languages,
  type LucideIcon,
  MessageSquare,
  PanelLeft,
  Presentation,
  Scale,
  Search,
  ShieldCheck,
  ShieldHalf,
  SunMoon,
} from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'

import { useDialog } from '../hooks/useDialog'
import { toggleLanguage } from '../hooks/useShortcuts'
import { toggleTheme } from '../hooks/useTheme'
import { api, type Conversation, streamAuditExport } from '../lib/api'
import { PRESENT, TOGGLE_PROTECTION } from '../lib/events'
import { toast } from '../lib/toast'
import { SCREENS, settingsLink } from '../screens/registry'

const RECENT = 5

/** `- id: rule` lines of the rule files, and the tools: what can be opened in the editor. */
export function policyEntries(files: { name: string; content: string }[]) {
  return files.flatMap((f) => {
    const id = f.name.endsWith('tools.yaml') ? /^\s*- name:\s*([\w.-]+)/ : /^\s*- id:\s*([\w.-]+)/
    return f.content.split('\n').flatMap((line, i) => {
      const name = id.exec(line)?.[1]
      return name ? [{ name, file: f.name, line: i + 1 }] : []
    })
  })
}

/** Without diacritics and capitals: "aprobari" finds "Aprobări". */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const matches = (value: string, search: string, keywords: string[] = []) => {
  const text = fold([value, ...keywords].join(' '))
  const words = fold(search).split(/\s+/)
  return words.every((w) => text.includes(w)) ? (text.startsWith(words[0]!) ? 1 : 0.5) : 0
}

/** Ctrl+K: go anywhere, or do one of the common actions, from the keyboard. */
export default function CommandPalette({
  onClose,
  onHelp,
  onToggleSidebar,
}: {
  onClose: () => void
  onHelp: () => void
  onToggleSidebar: () => void
}) {
  const { t } = useTranslation()
  const panel = useRef<HTMLDivElement>(null)
  useDialog(panel, true, onClose)
  const [recent, setRecent] = useState<Conversation[]>([])
  const [entries, setEntries] = useState<ReturnType<typeof policyEntries>>([])
  useEffect(() => {
    let alive = true
    // Without an answer only that group is missing.
    api.conversations().then((c) => alive && setRecent(c.slice(0, RECENT)), () => {})
    api.policyFiles().then((f) => alive && setEntries(policyEntries(f)), () => {})
    return () => {
      alive = false
    }
  }, [])

  const go = (hash: string) => () => {
    window.location.hash = hash
  }
  const item = (value: string, icon: LucideIcon, run: () => void, hint?: ReactNode, keywords?: string[]) => (
    <Item key={value} value={value} icon={icon} hint={hint} keywords={keywords} onSelect={() => { onClose(); run() }} />
  )

  return createPortal(
    <div className="ui-overlay flex items-start justify-center p-4 pt-[12vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={t('palette.title')}
        tabIndex={-1}
        className="ui-modal w-full max-w-xl overflow-hidden rounded-lg border border-border bg-surface text-sm shadow-[var(--shadow-lg)]"
      >
        <Command label={t('palette.title')} filter={matches} loop>
          <div className="flex items-center gap-3 border-b border-border px-4">
            <Search aria-hidden size={16} className="shrink-0 text-muted" />
            <Command.Input placeholder={t('palette.placeholder')} className="h-12 w-full bg-transparent outline-none! placeholder:text-muted" />
          </div>
          <Command.List className="palette-list max-h-[min(24rem,55vh)] overflow-y-auto p-2">
            <Command.Empty className="px-3 py-6 text-center text-muted">{t('palette.none')}</Command.Empty>
            <Command.Group heading={t('palette.go')}>
              {SCREENS.filter((s) => !s.hidden).map((s, i) => item(t(`nav.${s.id}`), s.icon, go(`#/${s.id}`), `Ctrl+${i + 1}`, [s.id]))}
            </Command.Group>
            <Command.Group heading={t('palette.actions')}>
              {item(t('palette.toggleProtection'), ShieldHalf, () => window.dispatchEvent(new Event(TOGGLE_PROTECTION)))}
              {item(t('palette.exportLog'), Download, () => void exportLog())}
              {item(t('palette.runLab'), FlaskConical, go('#/lab/run'))}
              {item(t('palette.verify'), ShieldCheck, () => void verify())}
              {item(t('palette.theme'), SunMoon, toggleTheme, 'Ctrl+Shift+T')}
              {item(t('palette.language'), Languages, toggleLanguage, 'Ctrl+Shift+L')}
              {item(t('palette.sidebar'), PanelLeft, onToggleSidebar, 'Ctrl+B')}
              {item(t('present.start'), Presentation, () => window.dispatchEvent(new Event(PRESENT)), 'F11')}
              {item(t('palette.shortcuts'), Keyboard, onHelp, '?')}
            </Command.Group>
            {recent.length > 0 && (
              <Command.Group heading={t('palette.recent')}>
                {recent.map((c) => (
                  <Item
                    key={c.id}
                    value={`${c.title} ${c.id}`}
                    label={c.title}
                    icon={MessageSquare}
                    onSelect={() => { onClose(); go(`#/chat/${c.id}`)() }}
                  />
                ))}
              </Command.Group>
            )}
            {entries.length > 0 && (
              <Command.Group heading={t('palette.rules')}>
                {entries.map((e) => (
                  <Item
                    key={`${e.file}:${e.line}`}
                    value={`${e.name} ${e.file}`}
                    label={<code className="text-xs">{e.name}</code>}
                    icon={e.file.endsWith('tools.yaml') ? ClipboardList : Scale}
                    hint={e.file}
                    onSelect={() => { onClose(); go(`#/policies/${encodeURIComponent(`${e.file}:${e.line}`)}`)() }}
                  />
                ))}
              </Command.Group>
            )}
          </Command.List>
        </Command>
      </div>
    </div>,
    document.body,
  )

  async function exportLog() {
    try {
      const r = await streamAuditExport({}, () => {})
      toast(t('toast.exported', { count: r.count }))
    } catch {
      toast(t('audit.exportFailed'), 'danger')
    }
  }

  async function verify() {
    try {
      const r = await api.verifyAudit()
      const ok = r.ok && r.signatures.state !== 'invalid'
      const action = { label: t('toast.open'), href: settingsLink('integrity') }
      if (ok) toast(t('palette.verifyOk', { n: r.checked }), 'ok', { action })
      else toast(t('palette.verifyBad'), 'danger', { key: 'integrity', action })
    } catch {
      toast(t('errors.network'), 'danger', { key: 'network' })
    }
  }
}

function Item({
  value,
  label = value,
  icon: Icon,
  hint,
  keywords,
  onSelect,
}: {
  value: string
  label?: ReactNode
  icon: LucideIcon
  hint?: ReactNode
  keywords?: string[]
  onSelect: () => void
}) {
  return (
    <Command.Item
      value={value}
      keywords={keywords}
      onSelect={onSelect}
      className="flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 aria-selected:bg-accent/15"
    >
      <Icon aria-hidden size={16} className="shrink-0 text-muted" />
      <span className="min-w-0 truncate">{label}</span>
      {hint && <span className="ml-auto shrink-0 text-xs text-muted">{hint}</span>}
    </Command.Item>
  )
}
