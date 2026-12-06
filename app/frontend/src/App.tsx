import { lazy, Suspense, useEffect, useState } from 'react'

import { ErrorBoundary } from './components/ErrorBoundary'
import { Sidebar } from './components/Sidebar'
import { usePolling } from './hooks/usePolling'
import { useTheme } from './hooks/useTheme'
import { api } from './lib/api'
import { ApprovalsScreen } from './screens/ApprovalsScreen'
import { ChatScreen } from './screens/ChatScreen'
import { DashboardScreen } from './screens/DashboardScreen'
import { FlowScreen } from './screens/FlowScreen'
import { ModelsScreen } from './screens/ModelsScreen'
import { PlaceholderScreen } from './screens/PlaceholderScreen'
import { PoliciesScreen } from './screens/PoliciesScreen'
import { SCREENS, type ScreenId, screenFromHash } from './screens/registry'
import { SettingsScreen } from './screens/SettingsScreen'

// The lab is loaded on first use: it keeps the start-up bundle small.
const LabScreen = lazy(() => import('./screens/LabScreen').then((m) => ({ default: m.LabScreen })))

const IMPLEMENTED = new Set<ScreenId>(['chat', 'flow', 'dashboard', 'approvals', 'policies', 'lab', 'models', 'settings'])

function useHashScreen(): ScreenId {
  const [screen, setScreen] = useState<ScreenId>(() => screenFromHash(window.location.hash))
  useEffect(() => {
    const onChange = () => setScreen(screenFromHash(window.location.hash))
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return screen
}

export default function App() {
  const screen = useHashScreen()
  const { theme, toggle } = useTheme()
  // Provider state stays visible in the sidebar on every screen (SRS §2.1.2).
  const providers = usePolling(api.providers, 5_000)
  const ollama = providers.data?.find((p) => p.provider === 'ollama') ?? null
  const def = SCREENS.find((s) => s.id === screen)

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar active={screen} provider={ollama} theme={theme} onToggleTheme={toggle} />
      <main className={`min-w-0 flex-1 ${screen === 'chat' || screen === 'flow' ? 'overflow-hidden' : 'overflow-y-auto'}`}>
        <ErrorBoundary key={screen}>
          <div key={screen} className="animate-fade-in h-full">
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
          {screen === 'settings' && <SettingsScreen />}
          {!IMPLEMENTED.has(screen) && def && <PlaceholderScreen screen={def} />}
          </div>
        </ErrorBoundary>
      </main>
    </div>
  )
}
