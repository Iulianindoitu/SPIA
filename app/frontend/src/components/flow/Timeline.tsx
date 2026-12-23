import { Play } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import type { AuditEvent, Verdict } from '../../lib/api'
import { Badge, type BadgeVariant } from '../ui/Badge'
import { IconButton } from '../ui/IconButton'
import { VerdictBadge } from '../VerdictBadge'
import { drawnNodes, durationOf, findingsIn, NODE_ICON, type NodeId, nodeOf } from './nodes'

const RING: Record<BadgeVariant | 'idle' | 'seen', string> = {
  idle: 'border-border bg-surface text-muted',
  seen: 'border-accent bg-surface text-accent',
  allow: 'border-allow-border bg-allow-bg text-allow-fg',
  warn: 'border-warn-border bg-warn-bg text-warn-fg',
  block: 'border-block-border bg-block-bg text-block-fg',
  review: 'border-review-border bg-review-bg text-review-fg',
  error: 'border-error-border bg-error-bg text-error-fg',
}

interface Props {
  events: AuditEvent[]
  verdict: Verdict
  step: number
  playing: boolean
  onOpen: (node: NodeId) => void
  onPlayFrom: (step: number) => void
}

/** The stages of a run from top to bottom, lit up to the current step of the replay. */
export function Timeline({ events, verdict, step, playing, onOpen, onPlayFrom }: Props) {
  const { t } = useTranslation()
  const nodes = drawnNodes(events)
  const reached = events.slice(0, step + 1)
  const ended = step >= events.length - 1
  const currentNode = events[step] && nodeOf(events[step])
  const currentRef = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (playing) currentRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [playing, currentNode])

  return (
    <ol aria-label={t('flow.pipeline')}>
      {nodes.map((n, i) => {
        const seen = reached.filter((e) => nodeOf(e) === n)
        const on = seen.length > 0
        const found = findingsIn(seen)
        const Icon = NODE_ICON[n]
        // Only S4 decides; a detector is "clean" or "found something", never ALLOW or BLOCK.
        const tone: keyof typeof RING = !on
          ? 'idle'
          : n === 'input' || n === 'action' // nothing is analysed here
            ? 'seen'
          : n === 'S4'
            ? (verdict.toLowerCase() as BadgeVariant)
            : found > 0
              ? 'warn'
              : 'allow'
        const next = nodes[i + 1]
        // While the run is replayed, the link into the current node carries a moving packet;
        // links already passed stay lit (a paused view does not move).
        const link = !next
          ? null
          : playing && next === currentNode
            ? 'active'
            : reached.some((e) => nodeOf(e) === next)
              ? 'done'
              : 'idle'
        const first = events.findIndex((e) => nodeOf(e) === n)
        const duration = durationOf(seen)
        const current = n === currentNode
        return (
          <li key={n} ref={current ? currentRef : undefined} data-node={n} className="flex gap-3">
            <div className="flex flex-col items-center">
              <span
                aria-hidden
                className={`grid size-9 shrink-0 place-items-center rounded-full border-2 transition-colors duration-200 ${RING[tone]}`}
              >
                <Icon size={16} />
              </span>
              {link && <span aria-hidden data-link={link} className={`flow-link flow-link-${link}`} />}
            </div>
            <div
              className={`mb-3 flex min-w-0 flex-1 items-center gap-1 rounded-md border bg-surface pr-1 transition-[border-color,box-shadow,opacity] duration-200 ${
                current ? 'flow-node-current border-accent' : 'border-border'
              } ${on ? '' : 'opacity-60'}`}
            >
              <button
                type="button"
                disabled={first < 0}
                aria-current={current ? 'step' : undefined}
                onClick={() => onOpen(n)}
                className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-3 py-2 text-left enabled:hover:bg-surface-2"
              >
                <span className="min-w-0 flex-1 basis-40">
                  <span className="block text-sm font-semibold">{t(`flow.node_${n}`)}</span>
                  <span className="block text-xs text-muted">{t(`flow.help_${n}`)}</span>
                </span>
                {duration && <span className="text-xs tabular-nums text-muted">{duration}</span>}
                {!on ? (
                  <span className="text-xs text-muted">{ended ? t('flow.notRun') : '—'}</span>
                ) : n === 'S4' ? (
                  <VerdictBadge verdict={verdict} compact />
                ) : n === 'input' ? (
                  <span className="text-xs text-muted">{t('flow.received')}</span>
                ) : n === 'action' ? (
                  <code className="text-xs [overflow-wrap:anywhere]">{seen.map((e) => e.type).join(', ')}</code>
                ) : (
                  <Badge variant={found > 0 ? 'warn' : 'allow'}>
                    {found > 0 ? t('flow.findings', { n: found }) : `✓ ${t('flow.clean')}`}
                  </Badge>
                )}
              </button>
              {first >= 0 && (
                <IconButton
                  icon={Play}
                  size="sm"
                  label={t('flow.playFrom', { stage: t(`flow.node_${n}`) })}
                  title={t('flow.playFrom', { stage: t(`flow.node_${n}`) })}
                  onClick={() => onPlayFrom(first)}
                />
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
