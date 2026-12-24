// The application itself: state of the protection, preferences, first-run guide, studies.

import type { PolicyProfile } from './agents'
import { apiGet, apiJson } from './client'
import type { ClassifierStatus } from './models'

/** The protection in force (spia_app/services/status.py): the worst level that applies, and
 *  everything that applies in `issues`. */
export interface ProtectionStatus {
  level: 'protected' | 'reduced' | 'chat_unprotected' | 'off'
  issues: ProtectionStatus['level'][]
  profile: PolicyProfile
  policy_version: string
  s2_active: boolean
  s2_state: ClassifierStatus['state']
  chat_protected: boolean
  demo_active: boolean
  demo_until_utc: string | null
}

/** Demonstration mode: protection OFF for agents, simulated tools only. */
export interface DemoStatus {
  allowed: boolean
  active: boolean
  until_utc: string | null
  reason: string | null
  started_utc: string | null
}

// ---- first-run guide (WIREFRAMES §9) -------------------------------------------------------

/** Look of the interface; null = never chosen. */
export interface UiPreferences {
  theme: 'light' | 'dark' | null
  language: 'ro' | 'en' | null
  accent: 'blue' | 'teal' | 'indigo' | null
  sidebar: 'expanded' | 'collapsed' | null
  zoom: '90' | '100' | '110' | '125' | null
  /** Windows notifications (default on) and the version check at start (default off). */
  notifications?: 'on' | 'off' | null
  updates?: 'on' | 'off' | null
}

export interface OnboardingState {
  done: boolean
  chat_model: string
  profile: PolicyProfile
  profiles: PolicyProfile[]
}

export interface UpdateInfo {
  state: 'newer' | 'current' | 'none' | 'failed'
  current: string
  latest: string | null
  url: string
}

export interface AppInfo {
  name: string
  version: string
  default_chat_model: string
}

/** User studies (RNF17 SUS, RNF18 integration time), stage 13. */
export interface StudyStats {
  n: number
  mean: number | null
  sd: number | null
  low: number | null
  high: number | null
  max: number | null
  met: boolean
}

export interface StudyResults {
  directory: string
  next_participant: string
  sus: { participant: string; role: string; score: number }[]
  sus_stats: StudyStats
  integration: { participant: string; start: string; first_call: string; minutes: number }[]
  integration_stats: StudyStats
}

export interface FirstCall {
  since: string
  first_call: string | null
  agent_id: string | null
  minutes: number | null
}

export const shellApi = {
  info: () => apiGet<AppInfo>('/info'),
  checkUpdates: () => apiJson<UpdateInfo>('POST', '/updates/check'),
  study: () => apiGet<StudyResults>('/study'),
  studySus: (body: {
    participant: string
    role: string
    answers: number[]
    tasks: { task: number; done: boolean; note: string }[]
  }) => apiJson<{ participant: string; role: string; score: number }>('POST', '/study/sus', body),
  studyIntegration: (body: { participant: string; start: string; first_call: string; note: string }) =>
    apiJson<{ minutes: number }>('POST', '/study/integration', body),
  studyFirstCall: (since: string) => apiGet<FirstCall>(`/study/first-call?since=${encodeURIComponent(since)}`),
  uiPreferences: () => apiGet<UiPreferences>('/ui-preferences'),
  saveUiPreferences: (patch: Partial<UiPreferences>) =>
    apiJson<UiPreferences>('PUT', '/ui-preferences', patch),
  onboarding: () => apiGet<OnboardingState>('/onboarding'),
  protection: () => apiGet<ProtectionStatus>('/protection'),
  setChatProtection: (on: boolean) => apiJson<ProtectionStatus>('PUT', '/protection/chat', { on }),
  demoMode: () => apiGet<DemoStatus>('/demo-mode'),
  setDemoMode: (active: boolean, minutes: number, reason: string) =>
    apiJson<DemoStatus>('PUT', '/demo-mode', { active, minutes, reason }),
  completeOnboarding: (chatModel: string, profile: PolicyProfile) =>
    apiJson<OnboardingState>('POST', '/onboarding/complete', { chat_model: chatModel, profile }),
  resetOnboarding: () => apiJson<OnboardingState>('POST', '/onboarding/reset'),
}
