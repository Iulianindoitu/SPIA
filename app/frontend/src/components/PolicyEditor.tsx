import { CheckCircle2, FileCode2, Save, XCircle } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ApiError, api, type PolicyFileView, type PolicyValidation } from '../lib/api'

/** Policy editor (RF29): YAML validated against every profile before it can be saved. */
export function PolicyEditor({ onSaved }: { onSaved: () => void }) {
  const { t } = useTranslation()
  const [files, setFiles] = useState<PolicyFileView[]>([])
  const [name, setName] = useState('balanced.yaml')
  const [text, setText] = useState('')
  const [result, setResult] = useState<PolicyValidation | null>(null)
  const [checked, setChecked] = useState<string | null>(null) // the text that was validated
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(async (select?: string) => {
    const list = await api.policyFiles()
    setFiles(list)
    const target = list.find((f) => f.name === (select ?? name)) ?? list[0]
    if (target) {
      setName(target.name)
      setText(target.content)
    }
    setResult(null)
    setChecked(null)
  }, [name])

  useEffect(() => {
    api
      .policyFiles()
      .then((answer) => {
        const list = Array.isArray(answer) ? answer : [] // an older service has no editor
        setFiles(list)
        const first = list[0]
        if (first) {
          setName(first.name)
          setText(first.content)
        }
      })
      .catch(() => setFiles([]))
  }, [])

  const current = files.find((f) => f.name === name)
  const dirty = current !== undefined && current.content !== text

  async function validate() {
    setMessage(null)
    const r = await api.validatePolicyFile(name, text)
    setResult(r)
    setChecked(r.ok ? text : null)
  }

  async function save() {
    if (!current) return
    try {
      const r = await api.savePolicyFile(name, text, current.sha256)
      setResult(r)
      if (r.ok) {
        setMessage({ ok: true, text: t('editor.saved') })
        await load(name)
        onSaved()
      }
    } catch (err) {
      const conflict = err instanceof ApiError && err.message === 'policy.file_changed'
      setMessage({ ok: false, text: conflict ? t('editor.conflict') : t('errors.generic') })
    }
  }

  return (
    <div className="rounded-lg border border-border bg-surface p-5">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <FileCode2 aria-hidden size={16} />
        {t('editor.title')}
      </h2>
      <p className="mt-1 text-xs text-muted">{t('editor.intro')}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select
          value={name}
          onChange={(e) => {
            const f = files.find((x) => x.name === e.target.value)
            setName(e.target.value)
            setText(f?.content ?? '')
            setResult(null)
            setChecked(null)
          }}
          aria-label={t('editor.file')}
          className="rounded-md border border-border bg-surface px-2 py-1 text-sm"
        >
          {files.map((f) => (
            <option key={f.name} value={f.name}>
              {f.name}
            </option>
          ))}
        </select>
        {dirty && <span className="text-xs text-warn">{t('editor.unsaved')}</span>}
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={() => void validate()} className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-xs hover:bg-surface-2">
            <CheckCircle2 aria-hidden size={12} />
            {t('editor.validate')}
          </button>
          <button
            type="button"
            disabled={!dirty || checked !== text}
            title={checked !== text ? t('editor.validateFirst') : undefined}
            onClick={() => void save()}
            className="btn-shine inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-accent-text disabled:opacity-50"
          >
            <Save aria-hidden size={12} />
            {t('editor.save')}
          </button>
        </div>
      </div>
      <textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setChecked(null)
        }}
        spellCheck={false}
        aria-label={t('editor.content')}
        className="mt-2 h-80 w-full resize-y rounded-md border border-border bg-surface-2 p-3 font-mono text-xs leading-5"
      />
      {result && (
        <div role="status" className="mt-2 text-xs">
          {result.ok ? (
            <p className="flex items-center gap-1 text-ok">
              <CheckCircle2 aria-hidden size={12} />
              {t('editor.valid', {
                profiles: Object.entries(result.profiles)
                  .map(([p, v]) => `${p} (${v})`)
                  .join(', '),
              })}
            </p>
          ) : (
            <ul className="space-y-1 text-danger">
              {result.issues.map((i, n) => (
                <li key={n} className="flex items-start gap-1">
                  <XCircle aria-hidden size={12} className="mt-0.5 shrink-0" />
                  <span>
                    <code>
                      {i.file ?? name}
                      {i.line ? `:${i.line}` : ''}
                    </code>{' '}
                    {i.message}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {message && <p className={`mt-1 text-xs ${message.ok ? 'text-ok' : 'text-danger'}`}>{message.text}</p>}
    </div>
  )
}
