import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import './index.css'
import i18n, { storedLanguage } from './i18n'
import App from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import { applyAccent } from './hooks/useAccent'
import { startLive } from './lib/live'
import { loadUiPrefs } from './lib/uiPrefs'

const root = document.getElementById('root')
if (!root) throw new Error('#root element missing')

await loadUiPrefs()
applyAccent()
await i18n.changeLanguage(storedLanguage())
document.documentElement.lang = i18n.language
startLive()

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
