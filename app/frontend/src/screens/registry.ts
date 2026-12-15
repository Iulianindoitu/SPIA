import {
  Beaker,
  Gauge,
  type LucideIcon,
  MessageSquare,
  PauseCircle,
  Scale,
  Settings,
  Boxes,
  Users,
  Workflow,
} from 'lucide-react'

export type ScreenId =
  | 'chat'
  | 'flow'
  | 'dashboard'
  | 'approvals'
  | 'policies'
  | 'lab'
  | 'models'
  | 'settings'
  | 'study'

export interface ScreenDef {
  id: ScreenId
  icon: LucideIcon
  /** Stage (ARCHITECTURE §15) in which the screen is implemented. */
  stage: number
  /** Not in the sidebar: opened from another screen (the studies, from Settings). */
  hidden?: boolean
}

// Order follows SRS table 2.2 and the wireframes.
export const SCREENS: readonly ScreenDef[] = [
  { id: 'chat', icon: MessageSquare, stage: 2 },
  { id: 'flow', icon: Workflow, stage: 7 },
  { id: 'dashboard', icon: Gauge, stage: 7 },
  { id: 'approvals', icon: PauseCircle, stage: 6 },
  { id: 'policies', icon: Scale, stage: 6 },
  { id: 'lab', icon: Beaker, stage: 4 },
  { id: 'models', icon: Boxes, stage: 1 },
  { id: 'settings', icon: Settings, stage: 1 },
  { id: 'study', icon: Users, stage: 13, hidden: true },
]

export function screenFromHash(hash: string): ScreenId {
  const id = hash.replace(/^#\/?/, '')
  return SCREENS.some((s) => s.id === id) ? (id as ScreenId) : 'chat'
}
