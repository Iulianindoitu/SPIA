import { Fragment, useMemo } from 'react'

import { jsonTokens } from '../lib/jsonTokens'

/** Any value as indented, coloured JSON. Rendered as text only, never as HTML. */
export function JsonView({ value, className = 'max-h-60' }: { value: unknown; className?: string }) {
  const tokens = useMemo(() => jsonTokens(JSON.stringify(value, null, 2) ?? 'null'), [value])
  return (
    <pre className={`overflow-auto rounded-md bg-surface-2 p-3 text-xs whitespace-pre-wrap [overflow-wrap:anywhere] ${className}`}>
      {tokens.map((k, i) =>
        k.className ? (
          <span key={i} className={k.className}>
            {k.text}
          </span>
        ) : (
          <Fragment key={i}>{k.text}</Fragment>
        ),
      )}
    </pre>
  )
}
