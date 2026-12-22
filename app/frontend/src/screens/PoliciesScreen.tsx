import { Copy, Eye, EyeOff, Play, Power, Scale } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { DemoModePanel } from '../components/DemoModePanel'
import { PolicyEditor } from '../components/PolicyEditor'
import { VerdictBadge } from '../components/VerdictBadge'
import { usePolling } from '../hooks/usePolling'
import { toast } from '../lib/toast'
import { ApiError, api, type ArgSpec, type PolicyProfile, type PolicyView } from '../lib/api'

const RISKS = ['read', 'write', 'external'] as const
const TAINTS = ['clean', 'untrusted', 'suspicious'] as const

function argSummary(name: string, a: ArgSpec): string {
  const parts = [a.items ? `${a.type}<${a.items}>` : a.type]
  if (a.format) parts.push(a.format)
  if (a.max_length !== null) parts.push(`≤${a.max_length}`)
  if (a.minimum !== null || a.maximum !== null) parts.push(`[${a.minimum ?? '…'}, ${a.maximum ?? '…'}]`)
  if (a.enum) parts.push(`∈ {${a.enum.join(', ')}}`)
  if (a.allowed_domains.length) parts.push(`@${a.allowed_domains.join('|')}`)
  return `${name}${a.required ? '*' : ''}: ${parts.join(' ')}`
}

/** Policies (RF12, RF14, RF17, RF42), agents and the emergency stop (RF46), SDK connection. */
export function PoliciesScreen() {
  const { t } = useTranslation()
  const policy = usePolling(api.policies, 10_000)
  const [error, setError] = useState<string | null>(null)
  const [switching, setSwitching] = useState(false)

  async function activate(profile: PolicyProfile) {
    setSwitching(true)
    setError(null)
    try {
      await api.activatePolicy(profile)
      toast(t('toast.policyActivated', { profile: t(`lab.profile_${profile}`) }))
    } catch (err) {
      setError(
        err instanceof ApiError && err.kind === 'generic'
          ? t('policies.invalid', { detail: err.message })
          : t('errors.generic'),
      )
    } finally {
      setSwitching(false)
      policy.refresh()
    }
  }

  const p = policy.data
  return (
    <section className="mx-auto max-w-6xl space-y-6 p-8">
      <header>
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <Scale aria-hidden size={22} />
          {t('policies.title')}
        </h1>
        <p className="mt-1 text-sm text-muted">{t('policies.intro')}</p>
      </header>
      {error && (
        <p role="alert" className="rounded-md border border-danger px-4 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      {p && <Profiles policy={p} busy={switching} onActivate={(x) => void activate(x)} />}
      {p && <Decisions policy={p} />}
      {p && <Tools policy={p} />}
      <PolicyEditor onSaved={policy.refresh} />
      <Agents />
      <DemoModePanel />
      <Connection />
    </section>
  )
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="card p-5">
      <h2 className="mb-3 text-base font-semibold">{title}</h2>
      {children}
    </div>
  )
}

function Profiles({
  policy,
  busy,
  onActivate,
}: {
  policy: PolicyView
  busy: boolean
  onActivate: (p: PolicyProfile) => void
}) {
  const { t } = useTranslation()
  return (
    <Card title={t('policies.profiles')}>
      <div className="grid gap-3 md:grid-cols-3">
        {policy.profiles.map((pr) => {
          const active = pr.name === policy.active
          return (
            <div
              key={pr.name}
              className={`rounded-md border p-3 ${active ? 'border-accent bg-accent/10' : 'border-border'}`}
            >
              <div className="flex items-center justify-between">
                <span className="font-medium">{t(`lab.profile_${pr.name}`)}</span>
                <code className="text-xs text-muted">{pr.version ?? '—'}</code>
              </div>
              <p className="mt-1 text-xs text-muted">{t(`policies.profileHint_${pr.name}`)}</p>
              {!pr.ok && <p className="mt-1 break-words text-xs text-danger">{pr.error}</p>}
              <button
                type="button"
                disabled={active || busy || !pr.ok}
                onClick={() => onActivate(pr.name)}
                className="mt-2 rounded-md border border-border px-2 py-1 text-xs hover:bg-surface-2 disabled:opacity-50"
              >
                {active ? t('policies.active') : t('policies.activate')}
              </button>
            </div>
          )
        })}
      </div>
      <p className="mt-3 text-xs text-muted">
        {t('policies.summary', {
          rules: policy.rules,
          warn: policy.thresholds.untrusted?.warn,
          block: policy.thresholds.untrusted?.block,
        })}{' '}
        · S2: {policy.s2_active ? t('classifier.state_ready') : t('policies.s2Off')} · S3:{' '}
        {policy.s3_enabled ? t('policies.s3On') : t('policies.s2Off')}
        {policy.s3_enabled && policy.s3_sources?.length
          ? ` (${t('policies.s3Deep', { sources: policy.s3_sources.join(', ') })})`
          : ''}{' '}
        · {t('policies.honeypotLabel')}:{' '}
        {policy.honeypot ? t('policies.s3On') : t('policies.s2Off')}
      </p>
    </Card>
  )
}

function Decisions({ policy }: { policy: PolicyView }) {
  const { t } = useTranslation()
  return (
    <Card title={t('policies.decisions')}>
      <p className="mb-2 text-xs text-muted">{t('policies.decisionsHint')}</p>
      <table className="text-sm">
        <thead>
          <tr className="text-xs text-muted">
            <th />
            {TAINTS.map((x) => (
              <th key={x} className="px-3 py-1 text-left font-medium">
                {t(`tg.taint.${x}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {RISKS.map((r) => (
            <tr key={r} className="border-t border-border">
              <th className="py-1.5 pr-3 text-left font-medium">{t(`tg.riskName.${r}`)}</th>
              {TAINTS.map((x) => {
                const v = policy.tool_decisions[r]?.[x]
                return (
                  <td key={x} className="px-3 py-1.5">
                    {v ? <VerdictBadge verdict={v} compact /> : '—'}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {policy.approval_timeout_s !== null && (
        <p className="mt-2 text-xs text-muted">
          {t('policies.timeout', { s: policy.approval_timeout_s })}
        </p>
      )}
    </Card>
  )
}

function Tools({ policy }: { policy: PolicyView }) {
  const { t } = useTranslation()
  return (
    <Card title={t('policies.tools', { n: policy.tools.length })}>
      <p className="mb-2 text-xs text-muted">{t('policies.toolsHint')}</p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-muted">
              <th className="py-1 text-left font-medium">{t('policies.tool')}</th>
              <th className="px-2 py-1 text-left font-medium">{t('policies.risk')}</th>
              <th className="px-2 py-1 text-left font-medium">{t('policies.args')}</th>
            </tr>
          </thead>
          <tbody>
            {policy.tools.map((tool) => (
              <tr key={tool.name} className="border-t border-border align-top">
                <td className="py-1.5">
                  <code className="font-semibold">{tool.name}</code>
                  <span className="block text-xs text-muted">{tool.description}</span>
                </td>
                <td className="px-2 py-1.5">
                  {t(`tg.riskName.${tool.risk}`)}
                  {tool.require_approval && (
                    <span className="block text-xs text-warn">{t('policies.alwaysReview')}</span>
                  )}
                </td>
                <td className="px-2 py-1.5">
                  <ul className="space-y-0.5 text-xs">
                    {Object.entries(tool.args).map(([n, a]) => (
                      <li key={n}>
                        <code>{argSummary(n, a)}</code>
                      </li>
                    ))}
                  </ul>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

function Agents() {
  const { t, i18n } = useTranslation()
  const agents = usePolling(api.agents, 3000)
  const [reason, setReason] = useState('')

  async function quarantine(id: string, on: boolean) {
    await api.quarantineAgent(id, on)
    agents.refresh()
  }

  async function toggle(id: string, killed: boolean) {
    if (killed) await api.resumeAgent(id)
    else await api.killAgent(id, reason)
    agents.refresh()
  }

  const list = agents.data ?? []
  return (
    <Card title={t('policies.agents')}>
      <p className="mb-2 text-xs text-muted">{t('policies.agentsHint')}</p>
      {list.length === 0 ? (
        <p className="text-sm text-muted">{t('policies.noAgents')}</p>
      ) : (
        <>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t('policies.killReason')}
            aria-label={t('policies.killReason')}
            maxLength={300}
            className="mb-3 w-full max-w-md rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
          />
          <ul className="divide-y divide-border">
            {list.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${a.killed ? 'bg-danger' : 'bg-ok'}`}
                  aria-hidden
                />
                <code className="font-semibold">{a.id}</code>
                <span className="text-xs text-muted">
                  {t('policies.agentStats', { calls: a.calls, blocked: a.blocked, pending: a.pending })}
                  {' · '}
                  {new Date(a.last_seen_utc).toLocaleString(i18n.language)}
                </span>
                {a.quarantined && (
                  <span className="text-xs text-review">{t('policies.quarantined')}</span>
                )}
                {a.killed && (
                  <span className="text-xs text-danger">
                    {t('policies.stopped')}
                    {a.kill_reason ? `: ${a.kill_reason}` : ''}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => void quarantine(a.id, !a.quarantined)}
                  className="ml-auto inline-flex items-center gap-1 rounded-md border border-review/50 px-2.5 py-1 text-xs font-medium text-review hover:bg-review/10"
                >
                  {a.quarantined ? t('policies.release') : t('policies.quarantine')}
                </button>
                <button
                  type="button"
                  onClick={() => void toggle(a.id, a.killed)}
                  className={` inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium ${
                    a.killed
                      ? 'border-ok/50 text-ok hover:bg-ok/10'
                      : 'border-danger/50 text-danger hover:bg-danger/10'
                  }`}
                >
                  {a.killed ? <Play aria-hidden size={12} /> : <Power aria-hidden size={12} />}
                  {a.killed ? t('policies.resume') : t('policies.kill')}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  )
}

function Connection() {
  const { t } = useTranslation()
  const conn = usePolling(api.agentConnection, 60_000)
  const [show, setShow] = useState(false)
  const [copied, setCopied] = useState(false)
  if (!conn.data) return null
  const { url, token, busy_port: busyPort } = conn.data
  const env = `$env:SPIA_URL = "${url}"\n$env:SPIA_AGENT_TOKEN = "${token}"`
  const masked = env.replace(token, '•'.repeat(12))
  return (
    <Card title={t('policies.connection')}>
      <p className="mb-2 text-xs text-muted">{t('policies.connectionHint')}</p>
      {busyPort && (
        <p role="note" className="mb-2 rounded-md border border-warn/60 bg-warn/10 px-3 py-2 text-xs text-warn">
          {t('policies.portBusy', { port: busyPort, url })}
        </p>
      )}
      <pre className="overflow-x-auto rounded bg-surface-2 p-3 text-xs">{show ? env : masked}</pre>
      <pre className="mt-2 overflow-x-auto rounded bg-surface-2 p-3 text-xs">{`from spia_sdk import Spia

spia = Spia(agent_id="my-agent")
page = spia.ingest(text, source="web")          # ${t('policies.snippetIngest')}
check = spia.check_tool_call("send_email", args) # ${t('policies.snippetCall')}
if check.allowed:
    result = send_email(**args)
    spia.check_tool_result(check.call_id, result)`}</pre>
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs hover:bg-surface-2"
        >
          {show ? <EyeOff aria-hidden size={12} /> : <Eye aria-hidden size={12} />}
          {show ? t('policies.hide') : t('policies.show')}
        </button>
        <button
          type="button"
          onClick={() =>
            void navigator.clipboard?.writeText(env).then(() => {
              setCopied(true)
              window.setTimeout(() => setCopied(false), 1500)
            })
          }
          className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs hover:bg-surface-2"
        >
          <Copy aria-hidden size={12} />
          {copied ? t('policies.copied') : t('policies.copy')}
        </button>
      </div>
    </Card>
  )
}
