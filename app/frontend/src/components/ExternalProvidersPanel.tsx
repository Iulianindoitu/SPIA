import { Cloud, Plus, Trash2, Wifi } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ApiError, api, type ExternalProvider } from '../lib/api'

const PRESETS = [
  { name: 'gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai' },
  { name: 'openai', url: 'https://api.openai.com/v1' },
  { name: 'local', url: 'http://127.0.0.1:1234/v1' },
]

/** External OpenAI-compatible providers (RF32, RF33); keys go to the Credential Manager. */
export function ExternalProvidersPanel() {
  const { t } = useTranslation()
  const [list, setList] = useState<ExternalProvider[]>([])
  const [name, setName] = useState('gemini')
  const [url, setUrl] = useState(PRESETS[0]?.url ?? '')
  const [key, setKey] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(() => {
    api.externalProviders().then(setList).catch(() => setList([]))
  }, [])
  useEffect(refresh, [refresh])

  async function add() {
    setBusy(true)
    setMsg(null)
    try {
      const st = await api.addExternalProvider({ name, base_url: url, api_key: key || null })
      setMsg(
        st.state === 'online'
          ? { ok: true, text: t('external.online', { name }) }
          : { ok: false, text: t([`external.${st.message_key ?? 'failed'}`, 'external.failed']) },
      )
      setKey('')
    } catch (err) {
      setMsg({ ok: false, text: err instanceof ApiError ? err.message : t('errors.generic') })
    } finally {
      setBusy(false)
      refresh()
    }
  }

  async function test(n: string) {
    const st = await api.testExternalProvider(n)
    setMsg(
      st.state === 'online'
        ? { ok: true, text: t('external.online', { name: n }) }
        : { ok: false, text: t([`external.${st.message_key ?? 'failed'}`, 'external.failed']) },
    )
  }

  async function remove(n: string) {
    await api.removeExternalProvider(n)
    refresh()
  }

  const input = 'rounded-md border border-border bg-surface px-2 py-1.5 text-sm'
  return (
    <div className="rounded-lg border border-border bg-surface p-5">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <Cloud aria-hidden size={16} />
        {t('external.title')}
      </h2>
      <p className="mt-1 text-sm text-muted">{t('external.intro')}</p>
      <p className="mt-2 rounded-md border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-warn">
        {t('external.privacy')}
      </p>
      {list.length > 0 && (
        <ul className="mt-3 divide-y divide-border">
          {list.map((p) => (
            <li key={p.name} className="flex flex-wrap items-center gap-2 py-2 text-sm">
              <code className="font-semibold">{p.name}</code>
              <span className="truncate text-xs text-muted">{p.base_url}</span>
              <span className="text-xs text-muted">
                {p.has_key ? t('external.keySaved') : t('external.noKey')} ·{' '}
                {t('external.models', { n: p.models.length })}
              </span>
              <button type="button" onClick={() => void test(p.name)} className="ml-auto inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs hover:bg-surface-2">
                <Wifi aria-hidden size={12} />
                {t('external.test')}
              </button>
              <button type="button" onClick={() => void remove(p.name)} aria-label={t('external.remove')} title={t('external.remove')} className="rounded-md border border-border p-1 text-muted hover:text-danger">
                <Trash2 aria-hidden size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 grid gap-2 md:grid-cols-[8rem_1fr_1fr_auto]">
        <select
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setUrl(PRESETS.find((p) => p.name === e.target.value)?.url ?? '')
          }}
          aria-label={t('external.name')}
          className={input}
        >
          {PRESETS.map((p) => (
            <option key={p.name} value={p.name}>
              {p.name}
            </option>
          ))}
        </select>
        <input value={url} onChange={(e) => setUrl(e.target.value)} aria-label={t('external.url')} className={input} />
        <input
          type="password"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder={t('external.key')}
          aria-label={t('external.key')}
          autoComplete="off"
          className={input}
        />
        <button
          type="button"
          disabled={busy || !url}
          onClick={() => void add()}
          className="btn-shine inline-flex items-center justify-center gap-1 rounded-md px-3 py-1.5 text-sm font-medium text-accent-text disabled:opacity-50"
        >
          <Plus aria-hidden size={14} />
          {t('external.add')}
        </button>
      </div>
      {msg && (
        <p role="status" className={`mt-2 text-xs ${msg.ok ? 'text-ok' : 'text-danger'}`}>
          {msg.text}
        </p>
      )}
    </div>
  )
}
