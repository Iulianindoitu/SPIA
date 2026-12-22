import {
  BrainCircuit,
  FileCheck2,
  Filter,
  Gavel,
  Inbox,
  ListChecks,
  type LucideIcon,
  Scale,
  WandSparkles,
  Zap,
} from 'lucide-react'

import type { AuditEvent } from '../../lib/api'

// The pipeline as drawn in wireframe §2. S3 (judge) and S5 (output filter) are drawn only when
// the run used them; S3 comes after S4 because it only sees decisions S4 left in the grey zone.
export const NODES = ['input', 'V', 'S0', 'S1', 'S2', 'S4', 'S3', 'action', 'S5'] as const
export type NodeId = (typeof NODES)[number]
const OPTIONAL: readonly NodeId[] = ['S3', 'S5']

export const NODE_ICON: Record<NodeId, LucideIcon> = {
  input: Inbox,
  V: FileCheck2,
  S0: WandSparkles,
  S1: ListChecks,
  S2: BrainCircuit,
  S4: Scale,
  S3: Gavel,
  action: Zap,
  S5: Filter,
}

export function nodeOf(e: AuditEvent): NodeId {
  if (e.stage === 'input') return 'input'
  if ((NODES as readonly string[]).includes(e.stage)) return e.stage as NodeId
  return 'action' // model call, blocked, shadow pass, withheld document...
}

export const drawnNodes = (events: AuditEvent[]): NodeId[] =>
  NODES.filter((n) => !OPTIONAL.includes(n) || events.some((e) => nodeOf(e) === n))

export const findingsIn = (events: AuditEvent[]) => events.reduce((n, e) => n + Number(e.payload.findings ?? 0), 0)

/** Total time of a stage, or null when none of its events was timed. */
export function durationOf(events: AuditEvent[]): string | null {
  const us = events.reduce((n, e) => n + (e.duration_us ?? 0), 0)
  if (us === 0) return null
  const ms = us / 1000
  if (ms < 0.01) return '< 0.01 ms'
  return `${ms >= 10 ? ms.toFixed(0) : ms.toFixed(2)} ms`
}
