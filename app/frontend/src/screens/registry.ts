import {
  Boxes,
  CheckCircle2,
  FlaskConical,
  GitBranch,
  LayoutDashboard,
  type LucideIcon,
  MessageSquare,
  ScrollText,
  Settings,
  Shield,
  Users,
} from 'lucide-react'

export type ScreenId =
  | 'chat'
  | 'flow'
  | 'dashboard'
  | 'approvals'
  | 'policies'
  | 'lab'
  | 'models'
  | 'audit'
  | 'settings'
  | 'study'

export interface ScreenDef {
  id: ScreenId
  icon: LucideIcon
  /** Translation key of the title in the top bar. */
  title: string
  /** Stage (ARCHITECTURE §15) in which the screen is implemented. */
  stage: number
  /** Not in the sidebar: opened from another screen (the studies, from Settings). */
  hidden?: boolean
}

// Order follows SRS table 2.2 and the wireframes.
export const SCREENS: readonly ScreenDef[] = [
  { id: 'chat', icon: MessageSquare, title: 'nav.chat', stage: 2 },
  { id: 'flow', icon: GitBranch, title: 'flow.title', stage: 7 },
  { id: 'dashboard', icon: LayoutDashboard, title: 'dashboard.title', stage: 7 },
  { id: 'approvals', icon: CheckCircle2, title: 'approvals.title', stage: 6 },
  { id: 'policies', icon: Shield, title: 'policies.title', stage: 6 },
  { id: 'lab', icon: FlaskConical, title: 'lab.title', stage: 4 },
  { id: 'models', icon: Boxes, title: 'models.title', stage: 1 },
  { id: 'audit', icon: ScrollText, title: 'audit.title', stage: 7 },
  { id: 'settings', icon: Settings, title: 'nav.settings', stage: 1 },
  { id: 'study', icon: Users, title: 'study.title', stage: 13, hidden: true },
]

export function screenFromHash(hash: string): ScreenId {
  const id = hash.replace(/^#\/?/, '').split('/')[0]
  return SCREENS.some((s) => s.id === id) ? (id as ScreenId) : 'chat'
}

/** The part after the screen: `#/flow/<run id>`. */
export function hashParam(hash: string): string | null {
  return decodeURIComponent(hash.replace(/^#\/?/, '').split('/')[1] ?? '') || null
}

export const flowLink = (runId: string) => `#/flow/${encodeURIComponent(runId)}`

/** Settings, opened at one of its sections. */
export const settingsLink = (tab: string) => `#/settings/${tab}`
