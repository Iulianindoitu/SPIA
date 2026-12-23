import { ArrowRight, CheckCircle2, Download, RefreshCw, ShieldCheck, XCircle } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  api,
  ApiError,
  type ModelInfo,
  type OnboardingState,
  type PolicyProfile,
  type PolicyView,
  type ProviderStatus,
  streamPull,
} from '../lib/api'
import { useDialog } from '../hooks/useDialog'
import { formatBytes } from '../lib/format'
import { ExternalProvidersPanel } from './ExternalProvidersPanel'

const OLLAMA_DOWNLOAD = 'https://ollama.com/download'
// A small model that runs on any laptop, for a quick first try (the default stays larger).
const LIGHT_MODEL = 'qwen3:0.6b'

const STAGES = ['S0', 'S1', 'S2', 'S3', 'S4', 'S5'] as const

const DOWN: ProviderStatus = {
  provider: 'ollama',
  url: '',
  state: 'unreachable',
  version: null,
  message_key: 'provider.unreachable',
  latency_ms: null,
}

/** Ollama's state and the installed models; never throws (down = unreachable, no models). */
async function probe(): Promise<[ProviderStatus, ModelInfo[]]> {
  try {
    const [providers, list] = await Promise.all([api.providers(), api.models()])
    return [providers.find((p) => p.provider === 'ollama') ?? DOWN, list.models]
  } catch {
    return [DOWN, []]
  }
}

interface Pull {
  model: string
  status: string
  pct: number | null
  error?: string
}

/**
 * First-run guide in three steps (WIREFRAMES §9): ① what SPIA does, ② Ollama, the chat model
 * (installed or downloaded here) and an optional external provider, ③ policy profile. The choices are saved on the server, so the guide
 * is shown once; it can be opened again from Settings.
 */
export function Onboarding({ initial, onDone }: { initial: OnboardingState; onDone: () => void }) {
  const { t, i18n } = useTranslation()
  const [step, setStep] = useState(0)
  const [provider, setProvider] = useState<ProviderStatus | null>(null)
  const [models, setModels] = useState<ModelInfo[]>([])
  const [model, setModel] = useState(initial.chat_model)
  const [profile, setProfile] = useState<PolicyProfile>(initial.profile)
  const [pull, setPull] = useState<Pull | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [policies, setPolicies] = useState<PolicyView | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  // Escape does nothing here: the guide is left with "Skip" or finished.
  useDialog(panel, true, () => {})
  useEffect(() => {
    api.policies().then(setPolicies, () => {}) // without it only the preview is missing
  }, [])

  const check = useCallback(() => {
    void probe().then(([status, list]) => {
      setProvider(status)
      setModels(list)
    })
  }, [])

  useEffect(() => {
    let cancelled = false
    void probe().then(([status, list]) => {
      if (cancelled) return
      setProvider(status)
      setModels(list)
    })
    return () => {
      cancelled = true
      abortRef.current?.abort()
    }
  }, [])

  const online = provider?.state === 'online'
  const installed = new Set(models.map((m) => m.name))
  const candidates = [initial.chat_model, LIGHT_MODEL, ...models.map((m) => m.name)].filter(
    (name, i, all) => all.indexOf(name) === i,
  )
  const pulling = pull !== null && !pull.error && pull.pct !== 100

  const download = async (name: string) => {
    const controller = new AbortController()
    abortRef.current = controller
    setPull({ model: name, status: '', pct: null })
    try {
      await streamPull(
        name,
        (ev) => {
          if (ev.type === 'progress') {
            const pct = ev.total ? Math.floor((100 * (ev.completed ?? 0)) / ev.total) : null
            setPull({ model: name, status: ev.status, pct: pct === 100 ? 99 : pct })
          } else if (ev.type === 'done') {
            setPull({ model: name, status: 'success', pct: 100 })
            check()
          } else {
            setPull({ model: name, status: '', pct: null, error: ev.key })
          }
        },
        controller.signal,
      )
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setPull({ model: name, status: '', pct: null, error: 'provider.pull_failed' })
      }
    }
  }

  const finish = async (chatModel: string, chosen: PolicyProfile) => {
    setSaving(true)
    setError(null)
    try {
      await api.completeOnboarding(chatModel, chosen)
      onDone()
    } catch (err) {
      setError(err instanceof ApiError ? `errors.${err.kind}` : 'errors.generic')
      setSaving(false)
    }
  }

  const steps = [t('onboarding.step1'), t('onboarding.step2'), t('onboarding.step3')]

  return (
    <div className="fixed inset-0 z-(--z-modal) flex items-center justify-center bg-bg/80 p-4 backdrop-blur-sm">
      <div
        ref={panel}
        role="dialog"
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby="onboarding-title"
        className="animate-fade-up flex max-h-full w-full max-w-2xl flex-col rounded-xl border border-border bg-surface p-6 shadow-xl"
      >
        <div className="flex items-center gap-2">
          <ShieldCheck aria-hidden size={22} className="text-accent" />
          <h2 id="onboarding-title" className="text-lg font-semibold">
            {t('onboarding.title')}
          </h2>
        </div>
        <p className="mt-1 text-sm text-muted">{t('onboarding.intro')}</p>

        <ol className="mt-4 flex gap-2 text-xs" aria-label={t('onboarding.progress')}>
          {steps.map((label, i) => (
            <li
              key={label}
              aria-current={i === step ? 'step' : undefined}
              className={`flex-1 rounded-md border px-2 py-1 ${
                i === step
                  ? 'border-accent bg-accent/10 font-medium'
                  : i < step
                    ? 'border-ok/50 text-ok'
                    : 'border-border text-muted'
              }`}
            >
              {i + 1}. {label}
            </li>
          ))}
        </ol>

        <div className="mt-4 min-h-48 flex-1 space-y-4 overflow-y-auto pr-1 text-sm">
          {step === 0 && (
            <>
              <p>{t('onboarding.welcome')}</p>
              <ol aria-label={t('flow.pipeline')} className="grid gap-2 sm:grid-cols-3">
                {STAGES.map((s) => (
                  <li key={s} className="flex items-start gap-2 rounded-md border border-border bg-surface-2 p-2.5">
                    <span className="flex items-center gap-1 font-mono text-xs font-semibold text-accent">
                      {s}
                      <ArrowRight aria-hidden size={12} />
                    </span>
                    <span className="text-xs">{t(`flow.help_${s}`)}</span>
                  </li>
                ))}
              </ol>
              <p className="text-xs text-muted">{t('onboarding.welcomeLocal')}</p>
            </>
          )}

          {step === 1 && (
            <div className="space-y-3">
              <p>{t('onboarding.ollamaIntro')}</p>
              {provider === null ? (
                <p className="text-muted">{t('provider.checking')}</p>
              ) : online ? (
                <p className="flex items-center gap-2 font-medium text-ok">
                  <CheckCircle2 aria-hidden size={16} />
                  {t('onboarding.ollamaFound', { version: provider.version ?? '?' })}
                </p>
              ) : (
                <div className="space-y-2">
                  <p className="flex items-center gap-2 font-medium text-danger">
                    <XCircle aria-hidden size={16} />
                    {t('onboarding.ollamaMissing')}
                  </p>
                  <p className="text-muted">
                    {t('onboarding.ollamaInstall')}{' '}
                    <a href={OLLAMA_DOWNLOAD} target="_blank" rel="noreferrer" className="text-accent underline">
                      {OLLAMA_DOWNLOAD}
                    </a>
                  </p>
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  setProvider(null)
                  check()
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs"
              >
                <RefreshCw aria-hidden size={12} />
                {t('onboarding.retry')}
              </button>
            </div>
          )}

          {step === 1 && (
            <fieldset className="space-y-2">
              <legend className="mb-2">{t('onboarding.modelIntro')}</legend>
              {candidates.map((name) => {
                const info = models.find((m) => m.name === name)
                const has = installed.has(name)
                return (
                  <div key={name} className="flex items-center gap-3 rounded-md border border-border px-3 py-2">
                    <label className="flex flex-1 items-center gap-2">
                      <input
                        type="radio"
                        name="chat-model"
                        value={name}
                        checked={model === name}
                        onChange={() => setModel(name)}
                      />
                      <span className="font-mono text-xs">{name}</span>
                      {name === initial.chat_model && (
                        <span className="rounded bg-accent/15 px-1.5 text-[11px] text-accent">
                          {t('onboarding.recommended')}
                        </span>
                      )}
                      {name === LIGHT_MODEL && name !== initial.chat_model && (
                        <span className="text-[11px] text-muted">{t('onboarding.light')}</span>
                      )}
                    </label>
                    {has ? (
                      <span className="text-[11px] text-muted">
                        {t('onboarding.installed')}
                        {info ? ` · ${formatBytes(info.size_bytes, i18n.language)}` : ''}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void download(name)}
                        disabled={!online || pulling}
                        className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs disabled:opacity-50"
                      >
                        <Download aria-hidden size={12} />
                        {t('onboarding.download')}
                      </button>
                    )}
                  </div>
                )
              })}
              {pull && (
                <div role="status" className="space-y-1 text-xs">
                  {pull.error ? (
                    <p className="text-danger">{t('onboarding.pullFailed', { model: pull.model })}</p>
                  ) : (
                    <>
                      <p>
                        {pull.pct === 100
                          ? t('onboarding.pulled', { model: pull.model })
                          : t('onboarding.pulling', { model: pull.model, status: pull.status })}
                      </p>
                      <div
                        role="progressbar"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={pull.pct ?? undefined}
                        className="h-1.5 overflow-hidden rounded-full bg-surface-2"
                      >
                        <div
                          className="h-full rounded-full bg-accent transition-[width]"
                          style={{ width: `${pull.pct ?? 5}%` }}
                        />
                      </div>
                    </>
                  )}
                </div>
              )}
              {!installed.has(model) && !pulling && (
                <p className="text-xs text-warn">{t('onboarding.notInstalled')}</p>
              )}
            </fieldset>
          )}
          {step === 1 && (
            <details>
              <summary className="cursor-pointer font-medium">{t('onboarding.external')}</summary>
              <div className="mt-2">
                <ExternalProvidersPanel />
              </div>
            </details>
          )}

          {step === 2 && (
            <fieldset className="space-y-2">
              <legend className="mb-2">{t('onboarding.profileIntro')}</legend>
              {initial.profiles.map((p) => (
                <label key={p} className="flex items-start gap-2 rounded-md border border-border px-3 py-2">
                  <input
                    type="radio"
                    name="profile"
                    value={p}
                    checked={profile === p}
                    onChange={() => setProfile(p)}
                    className="mt-1"
                  />
                  <span>
                    <span className="font-medium">{t(`lab.profile_${p}`)}</span>
                    {p === 'balanced' && (
                      <span className="ml-1 text-[11px] text-accent">{t('onboarding.recommended')}</span>
                    )}
                    <span className="block text-xs text-muted">{t(`policies.profileHint_${p}`)}</span>
                  </span>
                </label>
              ))}
              <Preview policies={policies} profile={profile} />
            </fieldset>
          )}
        </div>

        {error && (
          <p role="alert" className="mt-2 text-sm text-danger">
            {t(error)}
          </p>
        )}

        <div className="mt-5 flex items-center gap-2">
          <button
            type="button"
            onClick={() => void finish(initial.chat_model, initial.profile)}
            disabled={saving}
            className="text-xs text-muted underline hover:text-text"
          >
            {t('onboarding.skip')}
          </button>
          <span className="flex-1" />
          {step > 0 && (
            <button
              type="button"
              onClick={() => setStep((s) => s - 1)}
              disabled={saving}
              className="rounded-md border border-border px-3 py-1.5 text-sm"
            >
              {t('onboarding.back')}
            </button>
          )}
          {step < 2 ? (
            <button
              type="button"
              data-autofocus
              onClick={() => setStep((s) => s + 1)}
              disabled={step === 1 && pulling}
              className="btn-shine rounded-md px-3 py-1.5 text-sm font-medium text-accent-text"
            >
              {t('onboarding.next')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void finish(model, profile)}
              disabled={saving}
              className="btn-shine rounded-md px-3 py-1.5 text-sm font-medium text-accent-text disabled:opacity-60"
            >
              {t('onboarding.start')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

/** What the chosen profile does, read from its policy file. */
function Preview({ policies, profile }: { policies: PolicyView | null; profile: PolicyProfile }) {
  const { t, i18n } = useTranslation()
  const info = policies?.profiles.find((p) => p.name === profile)
  if (!policies || !info?.thresholds) return null
  const n = (v: number) => v.toLocaleString(i18n.language, { minimumFractionDigits: 2 })
  const limits = (key: string) => {
    const at = info.thresholds?.[key]
    return at ? t('onboarding.limits', { warn: n(at.warn), block: n(at.block) }) : '—'
  }
  const send = info.tool_decisions?.external?.untrusted
  return (
    <div aria-live="polite" className="rounded-md bg-surface-2 p-3 text-xs">
      <p className="mb-2 font-medium">{t('onboarding.preview', { rules: policies.rules })}</p>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
        <dt className="text-muted">{t('onboarding.yours')}</dt>
        <dd>{limits('trusted')}</dd>
        <dt className="text-muted">{t('onboarding.outside')}</dt>
        <dd>{limits('untrusted')}</dd>
        {send && (
          <>
            <dt className="text-muted">{t('onboarding.sending')}</dt>
            <dd>{t(`onboarding.send_${send}`)}</dd>
          </>
        )}
      </dl>
    </div>
  )
}
