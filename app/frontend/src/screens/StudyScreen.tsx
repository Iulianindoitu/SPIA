import { CheckCircle2, ClipboardList, Clock, FolderOpen, Timer, Users } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ApiError, api, type FirstCall, type StudyResults, type StudyStats } from '../lib/api'
import { toast } from '../lib/toast'

const TASKS = [1, 2, 3, 4, 5, 6, 7, 8] as const
const ITEMS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const
const ROLES = ['developer', 'security', 'other'] as const
const SUS_TARGET = 75
const MINUTES_TARGET = 30

type Tab = 'sus' | 'integration' | 'results'

const clock = (d: Date) => d.toTimeString().slice(0, 8)

/**
 * User studies of the SRS (RNF17 SUS, RNF18 integration), run from the application.
 * The sessions need people: this screen makes each one a few clicks for the moderator, and
 * writes the results in the format of scripts/study_score.py, in one folder for everybody.
 */
export function StudyScreen() {
  const { t } = useTranslation()
  const [tab, setTab] = useState<Tab>('sus')
  const [results, setResults] = useState<StudyResults | null>(null)
  const reload = useCallback(() => {
    void api.study().then(setResults, () => setResults(null))
  }, [])
  useEffect(reload, [reload])

  return (
    <section className="mx-auto max-w-5xl space-y-6 p-8">
      <header>
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <Users aria-hidden size={22} />
          {t('study.title')}
        </h1>
        <p className="mt-1 text-sm text-muted">{t('study.intro')}</p>
        {results && (
          <p className="mt-2 flex items-center gap-1.5 text-xs text-muted">
            <FolderOpen aria-hidden size={12} />
            {t('study.folder')} <code>{results.directory}</code>
          </p>
        )}
      </header>

      <div role="tablist" aria-label={t('study.title')} className="inline-flex rounded-lg border border-border p-0.5">
        {(['sus', 'integration', 'results'] as const).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`rounded-md px-3 py-1.5 text-sm ${tab === id ? 'bg-accent text-accent-text' : 'text-muted hover:text-text'}`}
          >
            {t(`study.tab_${id}`)}
          </button>
        ))}
      </div>

      {tab === 'sus' && results && (
        <SusSession key={results.next_participant} next={results.next_participant} onSaved={reload} />
      )}
      {tab === 'integration' && results && (
        <IntegrationSession key={results.next_participant} next={results.next_participant} onSaved={reload} />
      )}
      {tab === 'results' && results && <Results results={results} />}
    </section>
  )
}

function errorKey(err: unknown): string {
  if (err instanceof ApiError && err.kind === 'generic' && err.message.startsWith('study.')) {
    return `study.error.${err.message.slice(6)}`
  }
  return 'errors.generic'
}

// ---- SUS (RNF17) -------------------------------------------------------------------------

function SusSession({ next, onSaved }: { next: string; onSaved: () => void }) {
  const { t } = useTranslation()
  const [step, setStep] = useState<'tasks' | 'questionnaire' | 'done'>('tasks')
  const [participant, setParticipant] = useState(next)
  const [role, setRole] = useState<(typeof ROLES)[number]>('developer')
  const [tasks, setTasks] = useState<Record<number, { done: boolean; note: string }>>({})
  const [answers, setAnswers] = useState<Record<number, number>>({})
  const [score, setScore] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const answered = ITEMS.filter((i) => answers[i] !== undefined).length

  const save = async () => {
    setError(null)
    try {
      const row = await api.studySus({
        participant,
        role: t(`study.role_${role}`),
        answers: ITEMS.map((i) => answers[i]!),
        tasks: TASKS.map((task) => ({ task, done: tasks[task]?.done ?? false, note: tasks[task]?.note ?? '' })),
      })
      setScore(row.score)
      setStep('done')
      toast(t('study.saved', { participant }), 'ok')
    } catch (err) {
      setError(t(errorKey(err)))
    }
  }

  if (step === 'done') {
    return (
      <div className="card animate-fade-up space-y-3 p-6 text-center">
        <CheckCircle2 aria-hidden size={36} className="mx-auto text-ok" />
        <p className="text-lg font-semibold">{t('study.thanks')}</p>
        <p className="text-sm text-muted">{t('study.scoreOf', { participant, score })}</p>
        <button type="button" onClick={onSaved} className="btn-shine rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-text">
          {t('study.nextParticipant')}
        </button>
      </div>
    )
  }

  if (step === 'questionnaire') {
    return (
      <div className="card space-y-4 p-6">
        <div>
          <h2 className="text-lg font-semibold">{t('study.questionnaire')}</h2>
          <p className="text-sm text-muted">{t('study.questionnaireIntro')}</p>
          <div
            role="progressbar"
            aria-label={t('study.progress')}
            aria-valuemin={0}
            aria-valuemax={10}
            aria-valuenow={answered}
            className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-2"
          >
            <div className="h-full bg-accent transition-transform duration-300" style={{ width: '100%', transform: `translateX(${answered * 10 - 100}%)` }} />
          </div>
        </div>
        <ol className="space-y-3">
          {ITEMS.map((i) => (
            <li key={i} className="rounded-lg border border-border p-3">
              <fieldset>
                <legend className="text-sm font-medium">
                  {i}. {t(`study.sus_${i}`)}
                </legend>
                <div className="mt-2 flex items-center gap-2 text-xs text-muted">
                  <span className="w-24 text-right">{t('study.disagree')}</span>
                  {[1, 2, 3, 4, 5].map((v) => (
                    <label key={v} className="flex flex-col items-center gap-0.5">
                      <input
                        type="radio"
                        name={`q${i}`}
                        value={v}
                        checked={answers[i] === v}
                        onChange={() => setAnswers((a) => ({ ...a, [i]: v }))}
                        aria-label={`${i}: ${v}`}
                        className="size-4 accent-[var(--accent)]"
                      />
                      <span>{v}</span>
                    </label>
                  ))}
                  <span className="w-24">{t('study.agree')}</span>
                </div>
              </fieldset>
            </li>
          ))}
        </ol>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <button
          type="button"
          disabled={answered < 10}
          onClick={() => void save()}
          className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-text disabled:opacity-50"
        >
          {answered < 10 ? t('study.answerAll', { left: 10 - answered }) : t('study.submit')}
        </button>
      </div>
    )
  }

  return (
    <div className="card space-y-4 p-6">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <ClipboardList aria-hidden size={18} />
        {t('study.tasksTitle')}
      </h2>
      <p className="text-sm text-muted">{t('study.tasksIntro')}</p>
      <div className="flex flex-wrap gap-4">
        <label className="text-sm">
          {t('study.participant')}
          <input
            value={participant}
            onChange={(e) => setParticipant(e.target.value)}
            className="ml-2 w-24 rounded-md border border-border bg-surface px-2 py-1"
          />
        </label>
        <label className="text-sm">
          {t('study.role')}
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as (typeof ROLES)[number])}
            className="ml-2 rounded-md border border-border bg-surface px-2 py-1"
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {t(`study.role_${r}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <ol className="space-y-2">
        {TASKS.map((task) => (
          <li key={task} className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3">
            <label className="flex min-w-0 flex-1 items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={tasks[task]?.done ?? false}
                onChange={(e) =>
                  setTasks((all) => ({ ...all, [task]: { note: all[task]?.note ?? '', done: e.target.checked } }))
                }
                className="mt-0.5 size-4"
              />
              <span>
                <span className="font-medium">{task}.</span> {t(`study.task_${task}`)}
              </span>
            </label>
            <input
              value={tasks[task]?.note ?? ''}
              onChange={(e) =>
                setTasks((all) => ({ ...all, [task]: { done: all[task]?.done ?? false, note: e.target.value } }))
              }
              placeholder={t('study.note')}
              aria-label={t('study.noteFor', { task })}
              maxLength={300}
              className="w-56 rounded-md border border-border bg-surface px-2 py-1 text-xs"
            />
          </li>
        ))}
      </ol>
      <button
        type="button"
        disabled={!/^[A-Za-z0-9_-]{1,20}$/.test(participant)}
        onClick={() => setStep('questionnaire')}
        className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-text disabled:opacity-50"
      >
        {t('study.toQuestionnaire')}
      </button>
    </div>
  )
}

// ---- integration (RNF18) -----------------------------------------------------------------

function IntegrationSession({ next, onSaved }: { next: string; onSaved: () => void }) {
  const { t } = useTranslation()
  const [participant, setParticipant] = useState(next)
  const [start, setStart] = useState(() => clock(new Date()))
  const [watching, setWatching] = useState(false)
  const [found, setFound] = useState<FirstCall | null>(null)
  const [now, setNow] = useState(() => new Date())
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!watching || found?.first_call) return
    const tick = window.setInterval(() => setNow(new Date()), 1000)
    const poll = window.setInterval(() => {
      api.studyFirstCall(start).then(
        (r) => {
          if (r.first_call) {
            setFound(r)
            toast(t('study.callFound', { minutes: r.minutes?.toFixed(1) }), 'ok')
          }
        },
        () => {},
      )
    }, 2000)
    return () => {
      window.clearInterval(tick)
      window.clearInterval(poll)
    }
  }, [watching, found, start, t])

  const elapsed = (() => {
    const [h, m, s] = start.split(':').map(Number)
    const begin = new Date(now)
    begin.setHours(h ?? 0, m ?? 0, s ?? 0, 0)
    return Math.max(0, (now.getTime() - begin.getTime()) / 60000)
  })()
  const minutesTaken = found?.minutes ?? elapsed
  const over = minutesTaken >= MINUTES_TARGET

  const save = async () => {
    if (!found?.first_call) return
    setError(null)
    try {
      await api.studyIntegration({ participant, start, first_call: found.first_call, note })
      toast(t('study.saved', { participant }), 'ok')
      onSaved()
    } catch (err) {
      setError(t(errorKey(err)))
    }
  }

  return (
    <div className="card space-y-4 p-6">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Timer aria-hidden size={18} />
        {t('study.integrationTitle')}
      </h2>
      <p className="text-sm text-muted">{t('study.integrationIntro')}</p>
      <div className="flex flex-wrap items-end gap-4">
        <label className="text-sm">
          {t('study.participant')}
          <input
            value={participant}
            onChange={(e) => setParticipant(e.target.value)}
            disabled={watching}
            className="ml-2 w-24 rounded-md border border-border bg-surface px-2 py-1"
          />
        </label>
        <label className="text-sm">
          {t('study.start')}
          <input
            value={start}
            onChange={(e) => setStart(e.target.value)}
            disabled={watching}
            pattern="\d{2}:\d{2}(:\d{2})?"
            className="ml-2 w-24 rounded-md border border-border bg-surface px-2 py-1 tabular-nums"
          />
        </label>
        <button
          type="button"
          disabled={watching}
          onClick={() => setStart(clock(new Date()))}
          className="rounded-md border border-border px-2 py-1 text-sm hover:bg-surface-2 disabled:opacity-50"
        >
          {t('study.now')}
        </button>
        {!watching ? (
          <button
            type="button"
            onClick={() => {
              setFound(null)
              setNow(new Date())
              setWatching(true)
            }}
            className="rounded-md bg-accent px-4 py-1.5 text-sm font-medium text-accent-text"
          >
            {t('study.watch')}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setWatching(false)}
            className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-surface-2"
          >
            {t('study.stopWatching')}
          </button>
        )}
      </div>

      {watching && (
        <div className={`rounded-lg border p-4 ${found?.first_call ? 'border-ok/50 bg-ok/5' : 'border-border'}`}>
          <div className="flex items-center gap-3">
            <Clock aria-hidden size={18} className={found?.first_call ? 'text-ok' : 'animate-pulse text-accent'} />
            <span className={`text-3xl font-semibold tabular-nums ${over ? 'text-danger' : ''}`} aria-live="polite">
              {Math.floor(minutesTaken)}:{String(Math.floor((minutesTaken % 1) * 60)).padStart(2, '0')}
            </span>
            <span className="text-sm text-muted">{t('study.target', { minutes: MINUTES_TARGET })}</span>
          </div>
          <p className="mt-2 text-sm">
            {found?.first_call
              ? t('study.firstCall', { time: found.first_call, agent: found.agent_id })
              : t('study.waiting')}
          </p>
          {found?.first_call && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t('study.note')}
                aria-label={t('study.note')}
                maxLength={300}
                className="min-w-0 flex-1 rounded-md border border-border bg-surface px-2 py-1 text-sm"
              />
              <button
                type="button"
                onClick={() => void save()}
                className="rounded-md bg-accent px-4 py-1.5 text-sm font-medium text-accent-text"
              >
                {t('study.saveSession')}
              </button>
            </div>
          )}
        </div>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  )
}

// ---- results -----------------------------------------------------------------------------

function Results({ results }: { results: StudyResults }) {
  const { t } = useTranslation()
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <StatCard
        title={t('study.susResult')}
        stats={results.sus_stats}
        value={results.sus_stats.mean != null ? results.sus_stats.mean.toFixed(1) : '—'}
        detail={t('study.susDetail', { n: results.sus_stats.n, target: SUS_TARGET })}
      >
        {results.sus.map((r) => (
          <li key={r.participant} className="flex justify-between">
            <span>
              {r.participant} · {r.role}
            </span>
            <span className="tabular-nums">{r.score.toFixed(1)}</span>
          </li>
        ))}
      </StatCard>
      <StatCard
        title={t('study.integrationResult')}
        stats={results.integration_stats}
        value={results.integration_stats.max != null ? `${results.integration_stats.max.toFixed(1)} min` : '—'}
        detail={t('study.integrationDetail', { n: results.integration_stats.n, target: MINUTES_TARGET })}
      >
        {results.integration.map((r) => (
          <li key={r.participant} className="flex justify-between">
            <span>
              {r.participant} · {r.start} → {r.first_call}
            </span>
            <span className={`tabular-nums ${r.minutes >= MINUTES_TARGET ? 'text-danger' : ''}`}>{r.minutes.toFixed(1)} min</span>
          </li>
        ))}
      </StatCard>
    </div>
  )
}

function StatCard({
  title,
  stats,
  value,
  detail,
  children,
}: {
  title: string
  stats: StudyStats
  value: string
  detail: string
  children: React.ReactNode
}) {
  const { t } = useTranslation()
  return (
    <div className="card stat-tile space-y-2 p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">{title}</h2>
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
            stats.met ? 'bg-ok/15 text-ok' : 'bg-warn/15 text-warn'
          }`}
        >
          {stats.met ? t('study.met') : t('study.notYet')}
        </span>
      </div>
      <p className="text-3xl font-semibold tabular-nums">{value}</p>
      <p className="text-xs text-muted">{detail}</p>
      {stats.low != null && stats.n > 1 && (
        <p className="text-xs text-muted">{t('study.ci', { low: stats.low.toFixed(1), high: stats.high?.toFixed(1) })}</p>
      )}
      {stats.n === 0 ? (
        <p className="text-sm text-muted">{t('study.noSessions')}</p>
      ) : (
        <ul className="space-y-1 border-t border-border pt-2 text-sm">{children}</ul>
      )}
    </div>
  )
}
