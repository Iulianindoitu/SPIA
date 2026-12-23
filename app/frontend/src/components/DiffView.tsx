import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { diffLines, hunks } from '../lib/diff'

const LOOK = {
  same: { sign: ' ', className: 'text-muted' },
  add: { sign: '+', className: 'bg-allow-bg text-allow-fg' },
  del: { sign: '-', className: 'bg-block-bg text-block-fg' },
}

/** What changes between two texts. The sign is always there: colour is never the only mark. */
export function DiffView({ before, after }: { before: string; after: string }) {
  const { t } = useTranslation()
  const lines = useMemo(() => hunks(diffLines(before, after)), [before, after])
  const count = (kind: 'add' | 'del') => lines.filter((l) => l?.kind === kind).length
  return (
    <div>
      <p className="mb-2 text-xs text-muted">{t('editor.changes', { added: count('add'), removed: count('del') })}</p>
      <pre className="max-h-80 overflow-auto rounded-md border border-border py-1 text-xs leading-5">
        {lines.map((l, i) =>
          l === null ? (
            <div key={i} className="px-3 text-muted">
              ⋯
            </div>
          ) : (
            <div key={i} data-kind={l.kind} className={`px-3 whitespace-pre-wrap [overflow-wrap:anywhere] ${LOOK[l.kind].className}`}>
              <span className="mr-3 inline-block w-8 text-right tabular-nums select-none">{l.line}</span>
              {LOOK[l.kind].sign} {l.text}
            </div>
          ),
        )}
      </pre>
    </div>
  )
}
