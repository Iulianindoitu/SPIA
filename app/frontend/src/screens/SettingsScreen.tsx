import { Cpu, HardDrive, MemoryStick } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { AccentPicker } from '../components/AccentPicker'
import { AuditPanel } from '../components/AuditPanel'
import { usePolling } from '../hooks/usePolling'
import { LANGUAGES, type Language, setLanguage } from '../i18n'
import { SHOW_ONBOARDING } from '../lib/events'
import { api, type ResourceReport } from '../lib/api'
import { formatBytes } from '../lib/format'

/** Interface language and the resource plan; audit log settings follow in stage 9. */
export function SettingsScreen() {
  const { t, i18n } = useTranslation()
  return (
    <section className="mx-auto max-w-5xl space-y-6 p-8">
      <h1 className="text-2xl font-semibold">{t('nav.settings')}</h1>
      <div className="card space-y-4 p-5">
        <label className="flex items-center gap-4 text-sm">
          <span className="font-medium">{t('language.label')}</span>
          <select
            value={i18n.language}
            onChange={(e) => setLanguage(e.target.value as Language)}
            className="rounded-md border border-border bg-surface px-2 py-1"
          >
            {LANGUAGES.map((lng) => (
              <option key={lng} value={lng}>
                {t(`language.${lng}`)}
              </option>
            ))}
          </select>
        </label>
        <AccentPicker />
      </div>
      <div className="flex items-center justify-between gap-4 card p-5 text-sm">
        <span>
          <span className="font-medium">{t('onboarding.title')}</span>
          <span className="block text-xs text-muted">{t('onboarding.again')}</span>
        </span>
        <button
          type="button"
          onClick={() =>
            void api.resetOnboarding().then(() => window.dispatchEvent(new Event(SHOW_ONBOARDING)))
          }
          className="rounded-md border border-border px-3 py-1.5 text-xs"
        >
          {t('onboarding.open')}
        </button>
      </div>
      <div className="flex items-center justify-between gap-4 card p-5 text-sm">
        <span>
          <span className="font-medium">{t('study.title')}</span>
          <span className="block text-xs text-muted">{t('study.settingsIntro')}</span>
        </span>
        <a href="#/study" className="rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-2">
          {t('study.open')}
        </a>
      </div>
      <ResourcesPanel />
      <AuditPanel />
    </section>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[14rem_1fr] gap-3 py-1.5 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

function Meter({ value, label }: { value: number; label: string }) {
  const pct = Math.max(0, Math.min(100, value))
  const tone = pct > 85 ? 'bg-danger' : pct > 60 ? 'bg-warn' : 'bg-ok'
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      className="mt-1 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-surface-2"
    >
      <div className={`h-full ${tone}`} style={{ width: `${pct}%` }} />
    </div>
  )
}

export function ResourcesPanel() {
  const { t, i18n } = useTranslation()
  const { data } = usePolling<ResourceReport>(api.resources, 3000)
  const lng = i18n.language
  if (!data) return null
  const { plan, usage, loaded_models: loaded } = data
  const ramUsedPct = 100 * (1 - usage.ram_available_bytes / usage.ram_total_bytes)

  return (
    <div className="card p-5">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <Cpu aria-hidden size={16} />
        {t('resources.title')}
      </h2>
      <p className="mt-1 text-sm text-muted">{t('resources.intro')}</p>
      <dl className="mt-3 divide-y divide-border">
        <Row label={t('resources.cpu')}>
          {t('resources.cpuPlan', {
            threads: plan.num_thread,
            logical: plan.logical_cpus,
            percent: plan.expected_cpu_percent,
            cores: plan.physical_cores,
          })}
          <span className="block text-xs text-muted">
            {plan.thread_source === 'fixed'
              ? t('resources.cpuFixed')
              : t('resources.cpuShare', { share: plan.cpu_share })}
          </span>
        </Row>
        <Row label={t('resources.cpuNow')}>
          {Math.round(usage.cpu_percent)}%
          <Meter value={usage.cpu_percent} label={t('resources.cpuNow')} />
        </Row>
        <Row label={t('resources.ram')}>
          {t('resources.ramNow', {
            free: formatBytes(usage.ram_available_bytes, lng),
            total: formatBytes(usage.ram_total_bytes, lng),
          })}
          <Meter value={ramUsedPct} label={t('resources.ram')} />
        </Row>
        <Row label={t('resources.spia')}>{formatBytes(usage.spia_rss_bytes, lng)}</Row>
        <Row label={t('resources.placement')}>{t(`resources.placement_${plan.placement}`)}</Row>
        <Row label={t('resources.keepAlive')}>
          {t('resources.keepAliveValue', { value: plan.keep_alive })}
        </Row>
        <Row label={t('resources.context')}>
          {t('resources.contextValue', {
            ctx: plan.num_ctx.toLocaleString(lng),
            chars: plan.doc_budget_chars.toLocaleString(lng),
          })}
        </Row>
        <Row label={t('resources.loaded')}>
          {loaded.length === 0 ? (
            <span className="text-muted">{t('resources.noneLoaded')}</span>
          ) : (
            <ul className="space-y-1">
              {loaded.map((m) => (
                <li key={m.name} className="flex flex-wrap items-center gap-x-2">
                  <HardDrive aria-hidden size={12} className="text-muted" />
                  <code className="text-xs">{m.name}</code>
                  <span>
                    {t('resources.loadedRow', {
                      size: formatBytes(m.size_bytes, lng),
                      vram: formatBytes(m.vram_bytes, lng),
                    })}
                  </span>
                  {m.expires_at && (
                    <span className="text-xs text-muted">
                      {t('resources.unloadsAt', {
                        time: new Date(m.expires_at).toLocaleTimeString(lng),
                      })}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Row>
      </dl>
      <p className="mt-3 flex items-start gap-1.5 text-xs text-muted">
        <MemoryStick aria-hidden size={12} className="mt-0.5 shrink-0" />
        {t('resources.note')}
      </p>
    </div>
  )
}
