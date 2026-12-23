import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { DemoModeBanner } from './components/DemoModePanel'
import { ErrorBoundary } from './components/ErrorBoundary'
import { Onboarding } from './components/Onboarding'
import { Sidebar } from './components/Sidebar'
import { Toaster } from './components/Toaster'
import { ShortcutList } from './components/ShortcutList'
import { Topbar } from './components/Topbar'
import { Modal } from './components/ui/Modal'
import { usePolling } from './hooks/usePolling'
import { useShortcuts } from './hooks/useShortcuts'
import { useSidebar } from './hooks/useSidebar'
import { toggleTheme, useTheme } from './hooks/useTheme'
import { useApplyZoom } from './hooks/useZoom'
import { api, type OnboardingState } from './lib/api'
import { SHOW_ONBOARDING } from './lib/events'
import { dismissToast, toast } from './lib/toast'
import { ApprovalsScreen } from './screens/ApprovalsScreen'
import { AuditScreen } from './screens/AuditScreen'
import { ChatScreen } from './screens/ChatScreen'
import { DashboardScreen } from './screens/DashboardScreen'
import { FlowScreen } from './screens/FlowScreen'
import { ModelsScreen } from './screens/ModelsScreen'
import { PlaceholderScreen } from './screens/PlaceholderScreen'
import { PoliciesScreen } from './screens/PoliciesScreen'
import { SCREENS, type ScreenId, screenFromHash } from './screens/registry'
import { SettingsScreen } from './screens/SettingsScreen'
import { StudyScreen } from './screens/StudyScreen'

// The lab is loaded on first use: it keeps the start-up bundle small.
const CommandPalette = lazy(() => import('./components/CommandPalette'))
const LabScreen = lazy(() => import('./screens/LabScreen').then((m) => ({ default: m.LabScreen })))

const IMPLEMENTED = new Set<ScreenId>(['chat', 'flow', 'dashboard', 'approvals', 'policies', 'lab', 'models', 'audit', 'settings', 'study'])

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
    const load = () =>
      void api.onboarding().then(
        (s) => !cancelled && setState(s),
        () => {}, // the guide is optional: without it the app works as before
      )
    load()
    window.addEventListener(SHOW_ONBOARDING, load)
    return () => {
      cancelled = true
      window.removeEventListener(SHOW_ONBOARDING, load)
    }
  }, [])
  return [state, () => setState((s) => (s ? { ...s, done: true } : s))]
}

/** Tool calls waiting for the administrator, on every screen (stage 13). A new one raises a
 *  toast unless the Approvals screen is already open. It stays until it is handled, because
 *  an unanswered call expires. */
function usePendingApprovals(screen: ScreenId): number {
  const { t } = useTranslation()
  const queue = usePolling(api.approvals, 4_000)
  const count = queue.data?.length ?? 0
  const seen = useRef(0)
  useEffect(() => {
    if (count === 0 || screen === 'approvals') dismissToast('approvals')
    else if (count > seen.current)
      toast(t('toast.approvalWaiting', { count }), 'warn', {
        key: 'approvals',
        sticky: true,
        action: { label: t('toast.open'), href: '#/approvals' },
      })
    seen.current = count
  }, [count, screen, t])
  return count
}

export default function App() {
  const { t } = useTranslation()
  const screen = useHashScreen()
  const [onboarding, closeOnboarding] = useOnboarding()
  const [generation, setGeneration] = useState(0)
  const theme = useTheme()
  useApplyZoom()
  const sidebar = useSidebar()
  const [panel, setPanel] = useState<'palette' | 'shortcuts' | null>(null)
  useShortcuts({
    // not over another dialog, which waits for an answer
    onPalette: () => setPanel((p) => (p || document.querySelector('[role="dialog"][aria-modal="true"]') ? null : 'palette')),
    onHelp: () => setPanel('shortcuts'),
  })
  // Provider state stays visible in the sidebar on every screen (SRS §2.1.2).
  const providers = usePolling(api.providers, 5_000)
  const ollama = providers.data?.find((p) => p.provider === 'ollama') ?? null
  const pendingApprovals = usePendingApprovals(screen)
  const offline = providers.error?.kind === 'network'
  useEffect(() => {
    if (offline) toast(t('errors.network'), 'danger', { key: 'network' })
    else dismissToast('network')
  }, [offline, t])
  const def = SCREENS.find((s) => s.id === screen)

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
      <Sidebar
        active={screen}
        provider={ollama}
        collapsed={sidebar.collapsed}
        pendingApprovals={pendingApprovals}
      />
      <main className="app-backdrop flex min-h-0 min-w-0 flex-col overflow-hidden">
        <Topbar
          title={def ? t(def.title) : ''}
          collapsed={sidebar.collapsed}
          onToggleSidebar={sidebar.toggle}
          theme={theme}
          onToggleTheme={toggleTheme}
          onSearch={() => setPanel('palette')}
        />
        <DemoModeBanner />
        <div className="relative min-h-0 flex-1">
        <div className={`flex h-full flex-col ${screen === 'chat' ? 'overflow-hidden' : 'overflow-y-auto'}`}>
        <ErrorBoundary key={`${screen}-${generation}`}>
          <div key={screen} className="animate-screen-in min-h-0 flex-1">
          {screen === 'chat' && <ChatScreen />}
          {screen === 'lab' && (
            <Suspense fallback={null}>
              <LabScreen />
            </Suspense>
          )}
          {screen === 'flow' && <FlowScreen />}
          {screen === 'dashboard' && <DashboardScreen />}
          {screen === 'approvals' && <ApprovalsScreen />}
          {screen === 'policies' && <PoliciesScreen />}
          {screen === 'models' && <ModelsScreen />}
          {screen === 'audit' && <AuditScreen />}
          {screen === 'settings' && <SettingsScreen />}
          {screen === 'study' && <StudyScreen />}
          {!IMPLEMENTED.has(screen) && def && <PlaceholderScreen screen={def} />}
          </div>
        </ErrorBoundary>
        </div>
        <Toaster />
        </div>
      </main>
    </div>
  )
}
