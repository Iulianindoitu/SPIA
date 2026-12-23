import { CheckCircle2, FileCode2, RotateCcw, Save, XCircle } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useAddressTask } from '../hooks/useAddressTask'
import { ApiError, api, type PolicyFileView, type PolicyValidation } from '../lib/api'
import { toast } from '../lib/toast'
import { DiffView } from './DiffView'
import { Button } from './ui/Button'
import { Modal } from './ui/Modal'

const CodeEditor = lazy(() => import('./CodeEditor'))
const CHECK_DELAY_MS = 600

/** Policy editor (RF29): YAML checked against every profile while it is written, by the same
 *  loader that applies it. Only a text that passed can be saved, after its changes are shown. */
export function PolicyEditor({ onSaved }: { onSaved: () => void }) {
  const { t } = useTranslation()
  const [files, setFiles] = useState<PolicyFileView[]>([])
  const [name, setName] = useState('balanced.yaml')
  const [text, setText] = useState('')
  const [result, setResult] = useState<PolicyValidation | null>(null)
  const [checked, setChecked] = useState<string | null>(null) // the text that was validated
  const [error, setError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  const [saving, setSaving] = useState(false)
  const latest = useRef(0)
  const card = useRef<HTMLDivElement>(null)
  const [wanted, setWanted] = useState<{ file: string; line: number } | null>(null)

  const open = useCallback((file: PolicyFileView | undefined) => {
    latest.current++ // an answer still on its way is about another text
    setName(file?.name ?? '')
    setText(file?.content ?? '')
    setResult(null)
    setChecked(null)
    setChecking(false)
  }, [])

  const load = useCallback(
    async (select: string) => {
      const answer = await api.policyFiles()
      const list = Array.isArray(answer) ? answer : [] // an older service has no editor
      setFiles(list)
      open(list.find((f) => f.name === select) ?? list[0])
    },
    [open],
  )
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- set after the answer, not in the effect
    load('balanced.yaml').catch(() => setFiles([]))
  }, [load])

  const current = files.find((f) => f.name === name)
  const dirty = current !== undefined && current.content !== text

  // `#/policies/<file>:<line>`, from the command palette. An edit in progress is not lost: then
  // only a line of the same file can be shown.
  useAddressTask('policies', (param) => {
    const at = param.lastIndexOf(':')
    setWanted({ file: param.slice(0, at), line: Number(param.slice(at + 1)) || 1 })
    card.current?.scrollIntoView?.({ block: 'start' })
  })
  const target = wanted && files.find((f) => f.name === wanted.file)
  if (target && target.name !== name && !dirty) {
    setName(target.name)
    setText(target.content)
    setResult(null)
    setChecked(null)
  }
  const jump = target && target.name === name ? wanted : null

  const validate = useCallback(async () => {
    const turn = ++latest.current
    setError(null)
    setChecking(true)
    try {
      const r = await api.validatePolicyFile(name, text)
      if (turn !== latest.current) return
      setResult(r)
      setChecked(r.ok ? text : null)
    } catch {
      if (turn === latest.current) setError(t('errors.generic'))
    } finally {
      if (turn === latest.current) setChecking(false)
    }
  }, [name, text, t])

  // Checked by itself a moment after the last key.
  useEffect(() => {
    if (!dirty) return
    const timer = setTimeout(() => void validate(), CHECK_DELAY_MS)
    return () => clearTimeout(timer)
  }, [dirty, validate])

  async function save() {
    if (!current) return
    setSaving(true)
    try {
      const r = await api.savePolicyFile(name, text, current.sha256)
      setResult(r)
      if (r.ok) {
        toast(t('editor.saved'))
        await load(name)
        onSaved()
      }
    } catch (err) {
      const conflict = err instanceof ApiError && err.message === 'policy.file_changed'
      setError(t(conflict ? 'editor.conflict' : 'errors.generic'))
    } finally {
      setSaving(false)
      setReviewing(false)
    }
  }

  // An error in another file (one that uses this one) is listed below, not marked here.
  const issues = useMemo(() => (result?.issues ?? []).filter((i) => (i.file ?? name) === name), [result, name])
  const label = t('editor.content')
  const change = (value: string) => {
    setText(value)
    setChecked(null)
  }
  return (
    <div ref={card} className="card p-5">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <FileCode2 aria-hidden size={16} />
        {t('editor.title')}
      </h2>
      <p className="mt-1 text-xs text-muted">{t('editor.intro')}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select
          value={name}
          onChange={(e) => {
            setWanted(null)
            open(files.find((x) => x.name === e.target.value))
          }}
          disabled={dirty}
          title={dirty ? t('editor.finishFirst') : undefined}
          aria-label={t('editor.file')}
          className="rounded-md border border-border bg-surface px-2 py-1 text-sm disabled:opacity-60"
        >
          {files.map((f) => (
            <option key={f.name} value={f.name}>
              {f.name}
            </option>
          ))}
        </select>
        {dirty && <span className="text-xs text-warn">{t('editor.unsaved')}</span>}
        <div className="ml-auto flex gap-2">
          <Button size="sm" variant="ghost" disabled={!dirty} onClick={() => open(current)}>
            <RotateCcw aria-hidden size={12} />
            {t('ui.cancel')}
          </Button>
          <Button size="sm" loading={checking} onClick={() => void validate()}>
            {!checking && <CheckCircle2 aria-hidden size={12} />}
            {t('editor.validate')}
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={!dirty || checked !== text}
            title={checked !== text ? t('editor.validateFirst') : undefined}
            onClick={() => setReviewing(true)}
          >
            <Save aria-hidden size={12} />
            {t('editor.save')}
          </Button>
        </div>
      </div>
      <Suspense
        fallback={
          <textarea
            value={text}
            onChange={(e) => change(e.target.value)}
            spellCheck={false}
            aria-label={label}
            className="mt-2 h-96 w-full resize-y rounded-md border border-border bg-surface-2 p-3 font-mono text-xs leading-5"
          />
        }
      >
        <CodeEditor key={files.length ? name : ''} value={text} onChange={change} label={label} issues={issues} jump={jump} />
      </Suspense>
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
      {error && (
        <p role="alert" className="mt-1 text-xs text-danger">
          {error}
        </p>
      )}
      <Modal
        open={reviewing}
        onClose={() => setReviewing(false)}
        title={t('editor.review', { file: name })}
        footer={
          <>
            <Button onClick={() => setReviewing(false)}>{t('ui.cancel')}</Button>
            <Button data-autofocus variant="primary" loading={saving} onClick={() => void save()}>
              {t('editor.saveNow')}
            </Button>
          </>
        }
      >
        <p className="mb-3">{t('editor.reviewBody')}</p>
        <DiffView before={current?.content ?? ''} after={text} />
      </Modal>
    </div>
  )
}
