import { TriangleAlert } from 'lucide-react'
import { Component, type ErrorInfo, type ReactNode } from 'react'

import i18n from '../i18n'

interface State {
  error: Error | null
}

/**
 * A rendering error must never leave the user with an empty window (stage 3 incident,
 * 2026-12-05). The screen shows what happened and offers a reload; the rest of the app
 * (sidebar, other screens) keeps working.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('SPIA UI error', error, info.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <section role="alert" className="mx-auto flex max-w-xl flex-col items-center gap-3 p-16 text-center">
        <TriangleAlert aria-hidden size={36} className="text-warn" />
        <h1 className="text-lg font-semibold">{i18n.t('errors.crash')}</h1>
        <code className="max-w-full break-words rounded bg-surface-2 px-2 py-1 text-xs text-muted">
          {error.message}
        </code>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-text"
        >
          {i18n.t('errors.reload')}
        </button>
      </section>
    )
  }
}
