import { type ComponentType, lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { DemoModeBanner } from './components/DemoModePanel'
import { ErrorBoundary } from './components/ErrorBoundary'
import { Onboarding } from './components/Onboarding'
import { Sidebar } from './components/Sidebar'
import { Toaster } from './components/Toaster'
import { ScreenSkeleton } from './components/ScreenSkeleton'
import { ShortcutList } from './components/ShortcutList'
import { Topbar } from './components/Topbar'
import { Modal } from './components/ui/Modal'
import { usePolling } from './hooks/usePolling'
import { usePresentation } from './hooks/usePresentation'
import { useShortcuts } from './hooks/useShortcuts'
import { useSidebar } from './hooks/useSidebar'
import { toggleTheme, useTheme } from './hooks/useTheme'
import { updatesPref } from './hooks/useSwitches'
import { useApplyZoom } from './hooks/useZoom'
import i18n from './i18n'
import { api, type OnboardingState } from './lib/api'
import { SHOW_ONBOARDING } from './lib/events'
import { dismissToast, toast } from './lib/toast'
import { SCREENS, type ScreenId, screenFromHash, settingsLink } from './screens/registry'

const CommandPalette = lazy(() => import('./components/CommandPalette'))
// Each screen is its own file, loaded when it is first opened.
const SCREEN: Record<ScreenId, ComponentType> = {
  chat: lazy(() => import('./screens/ChatScreen').then((m) => ({ default: m.ChatScreen }))),
  flow: lazy(() => import('./screens/FlowScreen').then((m) => ({ default: m.FlowScreen }))),
  dashboard: lazy(() => import('./screens/DashboardScreen').then((m) => ({ default: m.DashboardScreen }))),
  approvals: lazy(() => import('./screens/ApprovalsScreen').then((m) => ({ default: m.ApprovalsScreen }))),
  policies: lazy(() => import('./screens/PoliciesScreen').then((m) => ({ default: m.PoliciesScreen }))),
  lab: lazy(() => import('./screens/LabScreen').then((m) => ({ default: m.LabScreen }))),
  models: lazy(() => import('./screens/ModelsScreen').then((m) => ({ default: m.ModelsScreen }))),
  audit: lazy(() => import('./screens/AuditScreen').then((m) => ({ default: m.AuditScreen }))),
  settings: lazy(() => import('./screens/SettingsScreen').then((m) => ({ default: m.SettingsScreen }))),
  study: lazy(() => import('./screens/StudyScreen').then((m) => ({ default: m.StudyScreen }))),
}

function useHashScreen(): ScreenId {
  const [screen, setScreen] = useState<ScreenId>(() => screenFromHash(window.location.hash))
  useEffect(() => {
    const onChange = () => setScreen(screenFromHash(window.location.hash))
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return screen
}

function useOnboarding(): [OnboardingState | null, () => void] {
  const [state, setState] = useState<OnboardingState | null>(null)
  useEffect(() => {
    let cancelled = false
    const load = (asked: boolean) =>
      void api.onboarding().then(
        // Asked for in Settings, it opens even for somebody who already has conversations.
        (s) => !cancelled && setState(asked ? { ...s, done: false } : s),
        () => {}, // the guide is optional: without it the app works as before
      )
    const show = () => load(true)
    load(false)
    window.addEventListener(SHOW_ONBOARDING, show)
    return () => {
      cancelled = true
      window.removeEventListener(SHOW_ONBOARDING, show)
    }
  }, [])
  return [state, () => setState((s) => (s ? { ...s, done: true } : s))]
}

/** Tool calls waiting for the administrator, on every screen (stage 13). A new one raises a
 *  toast unless the Approvals screen is already open. It stays until it is handled, because
 *  an unanswered call expires. */
function usePendingApprovals(screen: ScreenId): number {
  const queue = usePolling(api.approvals, 4_000, 'approvals')
  const count = queue.data?.length ?? 0
  const seen = useRef(0)
  useEffect(() => {
    if (count === 0 || screen === 'approvals') dismissToast('approvals')
    else if (count > seen.current)
      toast(() => i18n.t('toast.approvalWaiting', { count }), 'warn', {
        key: 'approvals',
        sticky: true,
        action: { label: () => i18n.t('toast.open'), href: '#/approvals' },
      })
    seen.current = count
  }, [count, screen])
  return count
}

/** Once at start, only if it was switched on in Settings → About. */
function useUpdateCheck(): void {
  const asked = useRef(false)
  useEffect(() => {
    if (asked.current || updatesPref.get() === 'off') return
    asked.current = true
    api.checkUpdates().then((u) => {
      if (u.state === 'newer')
        toast(() => i18n.t('update.newer', { version: u.latest }), 'info', {
          key: 'update',
          sticky: true,
          action: { label: () => i18n.t('toast.open'), href: settingsLink('about') },
        })
    }, () => {})
  }, [])
}

export default function App() {
  const { t } = useTranslation()
  const screen = useHashScreen()
  const [onboarding, closeOnboarding] = useOnboarding()
  const [generation, setGeneration] = useState(0)
  const theme = useTheme()
  const [presenting, stopPresenting] = usePresentation()
  useApplyZoom(presenting)
  useUpdateCheck()
  const sidebar = useSidebar()
  const [panel, setPanel] = useState<'palette' | 'shortcuts' | null>(null)
  useShortcuts({
    // not over another dialog, which waits for an answer
    onPalette: () => setPanel((p) => (p || document.querySelector('[role="dialog"][aria-modal="true"]') ? null : 'palette')),
    onHelp: () => setPanel('shortcuts'),
  })
  // Provider state stays visible in the sidebar on every screen (SRS §2.1.2).
  const providers = usePolling(api.providers, 5_000, 'providers')
  const ollama = providers.data?.find((p) => p.provider === 'ollama') ?? null
  const pendingApprovals = usePendingApprovals(screen)
  const offline = providers.error?.kind === 'network'
  useEffect(() => {
    if (offline) toast(t('errors.network'), 'danger', { key: 'network' })
    else dismissToast('network')
  }, [offline, t])
  const def = SCREENS.find((s) => s.id === screen)
  const Screen = SCREEN[screen]

  return (
    <div className="grid h-full grid-cols-[auto_minmax(0,1fr)] overflow-hidden">
      {onboarding && !onboarding.done && (
        <Onboarding
          initial={onboarding}
          onDone={() => {
            closeOnboarding()
            setGeneration((g) => g + 1) // remount the screen: it picks up the chosen model
            window.location.hash = '#/chat'
          }}
        />
      )}
      {panel === 'palette' && (
        <Suspense fallback={null}>
          <CommandPalette onClose={() => setPanel(null)} onHelp={() => setPanel('shortcuts')} onToggleSidebar={sidebar.toggle} />
        </Suspense>
      )}
      <Modal open={panel === 'shortcuts'} onClose={() => setPanel(null)} title={t('shortcuts.title')}>
        <ShortcutList />
      </Modal>
      <div className={presenting ? 'hidden' : 'contents'}>
        <Sidebar
          active={screen}
          provider={ollama}
          collapsed={sidebar.collapsed}
          pendingApprovals={pendingApprovals}
        />
      </div>
      <main className="app-backdrop col-start-2 flex min-h-0 min-w-0 flex-col overflow-hidden">
        <div className={presenting ? 'hidden' : 'contents'}>
          <Topbar
            title={def ? t(def.title) : ''}
            collapsed={sidebar.collapsed}
            onToggleSidebar={sidebar.toggle}
            theme={theme}
            onToggleTheme={toggleTheme}
            onSearch={() => setPanel('palette')}
          />
        </div>
        <DemoModeBanner />
        <div className="relative min-h-0 flex-1">
        <div className={`flex h-full flex-col ${screen === 'chat' ? 'overflow-hidden' : 'overflow-y-auto'}`}>
        <ErrorBoundary key={`${screen}-${generation}`}>
          <div key={screen} className="animate-screen-in min-h-0 flex-1">
          <Suspense fallback={<ScreenSkeleton screen={screen} />}>
            <Screen />
          </Suspense>
          </div>
        </ErrorBoundary>
        </div>
        {/* Hidden, not removed: what still waits for an answer comes back afterwards. */}
        <div className={presenting || (onboarding && !onboarding.done) ? 'hidden' : 'contents'}>
          <Toaster />
        </div>
        </div>
        {/* A row of its own, so it never covers anything of the screen. */}
        {presenting && (
          <div className="flex shrink-0 justify-end border-t border-border bg-surface px-3 py-1">
            <button type="button" onClick={stopPresenting} className="ui-interactive rounded-md px-2 text-xs text-muted hover:text-text">
              {t('present.exit')}
            </button>
          </div>
        )}
      </main>
    </div>
  )
}
