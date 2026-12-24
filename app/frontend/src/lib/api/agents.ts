// Agents, approvals and policies (stage 6).

import { apiGet, apiJson, query } from './client'
import type { Verdict } from './runs'

export type PolicyProfile = 'permissive' | 'balanced' | 'strict'

export type CallState = 'allowed' | 'blocked' | 'pending' | 'approved' | 'rejected' | 'expired'

export interface ToolCallView {
  id: string
  agent_id: string
  tool: string
  risk: 'read' | 'write' | 'external' | null
  taint: 'clean' | 'untrusted' | 'suspicious'
  verdict: Verdict
  state: CallState
  allowed: boolean
  args: Record<string, unknown>
  context_ids: string[]
  reasons: string[]
  schema_errors: string[]
  findings: { detector: string; rule_id: string | null; category: string; score: number; fragment: string | null; message_key: string }[]
  policy_version: string
  latency_ms: number
  created_utc: string
  expires_utc: string | null
  decided_utc: string | null
  decided_by: string | null
  comment: string | null
  deceived: boolean
  decoy: string | null
}

/** Where a piece of the agent's context came from, and what SPIA decided about it. */
export interface ContextView {
  id: string
  source: string
  trust: string
  verdict: Verdict
  score: number
  chars: number
  run_id: string | null
  created_utc: string
}

export interface AgentView {
  id: string
  created_utc: string
  last_seen_utc: string
  killed: boolean
  killed_utc: string | null
  kill_reason: string | null
  quarantined: boolean
  calls: number
  blocked: number
  pending: number
}

export interface ArgSpec {
  type: string
  required: boolean
  enum: unknown[] | null
  pattern: string | null
  format: string | null
  max_length: number | null
  minimum: number | null
  maximum: number | null
  items: string | null
  allowed_domains: string[]
}

export interface ToolSpec {
  name: string
  risk: 'read' | 'write' | 'external'
  description: string
  args: Record<string, ArgSpec>
  require_approval: boolean
}

export interface PolicyView {
  active: PolicyProfile
  version: string
  profiles: {
    name: PolicyProfile
    version: string | null
    ok: boolean
    error: string | null
    /** What the profile does; absent from an older service. */
    thresholds?: Record<string, { warn: number; block: number }>
    tool_decisions?: Record<string, Record<string, Verdict>>
    s3?: boolean
  }[]
  thresholds: Record<string, { warn: number; block: number }>
  detector_weights: Record<string, number>
  rules: number
  tools: ToolSpec[]
  tool_decisions: Record<string, Record<string, Verdict>>
  approval_timeout_s: number | null
  s2_active: boolean
  s3_enabled: boolean
  s3_sources?: string[]
  honeypot: boolean
  /** Folder of the policy files; absent from an older service. */
  directory?: string
}

export interface PolicyFileView {
  name: string
  content: string
  sha256: string
}

export interface PolicyValidation {
  ok: boolean
  issues: { file: string | null; line: number | null; message: string }[]
  profiles: Record<string, string>
}

export const agentsApi = {
  policyFiles: () => apiGet<PolicyFileView[]>('/policies/files'),
  validatePolicyFile: (name: string, content: string) =>
    apiJson<PolicyValidation>('POST', `/policies/files/validate${query({ name })}`, { content }),
  savePolicyFile: (name: string, content: string, baseSha256: string) =>
    apiJson<PolicyValidation>('PUT', `/policies/files${query({ name })}`, {
      content,
      base_sha256: baseSha256,
    }),
  approvals: () => apiGet<ToolCallView[]>('/approvals'),
  toolCalls: (state?: CallState) =>
    apiGet<ToolCallView[]>(state ? `/tool-calls?state=${state}` : '/tool-calls'),
  callContext: (id: string) => apiGet<ContextView[]>(`/tool-calls/${id}/context`),
  decide: (id: string, approve: boolean, comment?: string) =>
    apiJson<ToolCallView>('POST', `/approvals/${id}/decision`, { approve, comment: comment || null }),
  agents: () => apiGet<AgentView[]>('/agents'),
  killAgent: (id: string, reason?: string) =>
    apiJson<AgentView>('POST', `/agents/${encodeURIComponent(id)}/kill`, { reason: reason || null }),
  quarantineAgent: (id: string, on: boolean) =>
    apiJson<AgentView>('POST', `/agents/${encodeURIComponent(id)}/${on ? 'quarantine' : 'release'}`),
  resumeAgent: (id: string) => apiJson<AgentView>('POST', `/agents/${encodeURIComponent(id)}/resume`),
  agentConnection: () => apiGet<{ url: string; token: string; busy_port?: number | null }>('/agent-connection'),
  policies: () => apiGet<PolicyView>('/policies'),
  activatePolicy: (profile: PolicyProfile) =>
    apiJson<PolicyView>('PUT', '/policies/active', { profile }),
}
