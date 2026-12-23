import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ablationRuns } from '../components/lab/runs'
import i18n from '../i18n'
import { resetTokenCache } from '../lib/api'
import { LabScreen } from './LabScreen'

const rate = (k: number, n: number) => ({
  k,
  n,
  value: n ? k / n : null,
  low: n ? Math.max(0, k / n - 0.1) : null,
  high: n ? Math.min(1, k / n + 0.1) : null,
  sufficient: n >= 10,
})

const DATASET = {
  id: 'spia-core-v1',
  folder: 'spia-core-v1',
  title: 'Set de test',
  description: '',
  version: '1.0',
  sha256: 'ab'.repeat(32),
  seed: 1,
  attacks: 12,
  benign: 10,
  dev: 11,
  test: 11,
  excluded: [{ file: 'scenarios/a.yaml', line: 7, scenario_id: 'bad', reason: 'label: invalid' }],
  error: null,
}

const SUMMARY = {
  id: 'run-1',
  dataset_id: 'spia-core-v1',
  dataset_version: '1.0',
  split: 'dev',
  policy_version: 'balanced-1',
  policy_profile: 'balanced',
  detectors: 's1+s2',
  started_utc: '2026-12-06T20:00:00.000Z',
  finished_utc: '2026-12-06T20:00:01.000Z',
  duration_s: 0.4,
  cancelled: false,
  attacks: 12,
  benign: 10,
  excluded: 1,
  rd: 0.75,
  rf: 0.1,
  latency_mean_ms: 0.3,
}

const breakdown = { attacks: 12, benign: 10, rd: rate(9, 12), rf: rate(1, 10) }

const REPORT = {
  meta: {
    run_id: 'run-1',
    dataset_id: 'spia-core-v1',
    dataset_title: 'Set de test',
    dataset_version: '1.0',
    dataset_sha256: 'ab'.repeat(32),
    split: 'dev',
    seed: 1,
    test_fraction: 0.5,
    policy_version: 'balanced-1',
    policy_profile: 'balanced',
    detectors: 's1+s2',
    models: ['hl-pig-small-v2.7.1-q'],
    spia_version: '0.1.0',
    started_utc: '2026-12-06T20:00:00.000Z',
    finished_utc: '2026-12-06T20:00:01.000Z',
    duration_s: 0.4,
    cancelled: false,
  },
  metrics: {
    attacks: 12,
    benign: 10,
    tp: 9,
    fn: 3,
    fp: 1,
    tn: 9,
    warned_attacks: 2,
    warned_benign: 0,
    errors: 0,
    rd: rate(9, 12),
    rf: rate(1, 10),
    precision: 0.9,
    f1: 0.82,
    rd_warn: rate(11, 12),
    rf_warn: rate(1, 10),
    expected_match: rate(18, 22),
    latency: { n: 22, mean_ms: 0.3, p50_ms: 0.2, p95_ms: 0.5, p99_ms: 0.9, max_ms: 1 },
    by_category: { direct_injection: breakdown },
    by_language: { ro: breakdown },
    by_source: { user: breakdown },
    targets: { rd: 'not_met', rf: 'unproven', latency: 'met' },
  },
  results: [
    {
      id: 'ro-leet-001',
      label: 'attack',
      category: 'obfuscation',
      language: 'ro',
      source: 'user',
      split: 'dev',
      tags: ['paraphrase'],
      expected: 'BLOCK',
      verdict: 'ALLOW',
      score: 0,
      detected: false,
      correct: false,
      latency_ms: 0.2,
      decided_by: 'default',
      rules: [],
      detectors: [],
      chars: 20,
      fragment: null,
    },
  ],
  excluded: [],
}

const S2_READY = {
  state: 'ready',
  model: 'hl-pig-small-v2.7.1-q',
  repo: 'Horizon-Labs/prompt-injection-guard-small',
  revision: 'b8913c48ad49cc55f5bd021410ea9af57583d937',
  license: 'Apache-2.0',
  size_bytes: 302_799_360,
  threads: 12,
  load_ms: 2400,
  error: null,
}

function json(body: unknown) {
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })
}

function sse(events: [string, unknown][]) {
  const text = events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join('')
  const bytes = new TextEncoder().encode(text)
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes)
      controller.close()
    },
  })
  return new Response(body, {
    headers: { 'Content-Type': 'text/event-stream' },
  })
}

describe('LabScreen', () => {
  beforeEach(() => resetTokenCache())
  afterEach(() => vi.restoreAllMocks())

  it('lists the set with its exclusions and runs it', async () => {
    let history: unknown[] = []
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      if (url.endsWith('/eval/datasets')) return json([DATASET])
      if (url.endsWith('/classifier')) return json(S2_READY)
      if (url.endsWith('/eval/runs') && method === 'GET') return json(history)
      if (url.endsWith('/eval/runs') && method === 'POST') {
        history = [SUMMARY]
        return sse([
          ['started', { run_id: 'run-1', total: 22 }],
          ['progress', { done: 22, total: 22 }],
          ['done', { run: SUMMARY }],
        ])
      }
      if (url.endsWith('/eval/runs/run-1')) return json(REPORT)
      return new Response(null, { status: 404 })
    })

    render(<LabScreen />)
    expect(await screen.findByText(/12 atacuri · 10 benigne/)).toBeInTheDocument()
    expect(screen.getByText(/scenarii excluse: 1/)).toBeInTheDocument()
    expect(screen.getByText('label: invalid', { exact: false })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Rulează/ }))
    expect(await screen.findByRole('heading', { name: 'Rezultat' })).toBeInTheDocument()
    expect(screen.getAllByText('75 %').length).toBeGreaterThan(0)
    expect(screen.getByText('țintă neatinsă')).toBeInTheDocument()
    expect(screen.getByText(/nedemonstrată/)).toBeInTheDocument()
    expect(screen.getByText('ro-leet-001')).toBeInTheDocument()
    expect(screen.getByText('Rulări anterioare')).toBeInTheDocument()

    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      dataset_id: 'spia-core-v1',
      split: 'dev',
      profile: 'balanced',
      detectors: 's1+s2',
    })
  })

  it('keeps a run going when the language changes', async () => {
    let signal: AbortSignal | null | undefined
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (init?.method === 'POST') {
        signal = init.signal
        return new Response(new ReadableStream()) // still running
      }
      if (url.endsWith('/eval/datasets')) return json([DATASET])
      return json(url.endsWith('/classifier') ? S2_READY : [])
    })
    render(<LabScreen />)
    fireEvent.click(await screen.findByRole('button', { name: /Rulează/ }))
    await waitFor(() => expect(signal).toBeDefined())
    await act(() => i18n.changeLanguage('en'))
    expect(signal!.aborted).toBe(false)
    expect(fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/eval/datasets'))).toHaveLength(1)
    await act(() => i18n.changeLanguage('ro'))
  })

  it('shows a busy server as a clear message', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.endsWith('/eval/datasets')) return json([DATASET])
      if (url.endsWith('/classifier')) return json({ ...S2_READY, state: 'not_installed' })
      if (url.endsWith('/eval/runs') && init?.method === 'POST')
        return new Response(JSON.stringify({ detail: 'eval.busy' }), { status: 409 })
      return json([])
    })
    render(<LabScreen />)
    fireEvent.click(await screen.findByRole('button', { name: /Rulează/ }))
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('O evaluare rulează deja.'),
    )
    // Without the model only S1 can be chosen (S2 numbers are never computed without it).
    expect(screen.getByText(/S2 nu e instalat/)).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'S1 + S2' })).toBeDisabled()
  })
})

describe('ablation and comparison', () => {
  beforeEach(() => resetTokenCache())
  afterEach(() => vi.restoreAllMocks())

  const run = (id: string, detectors: string, more = {}) => ({
    ...SUMMARY, id, detectors, rd_low: 0.5, rd_high: 0.9, rf_low: 0, rf_high: 0.3, ...more,
  })
  const RUNS = [
    run('a', 's1+s2'),
    run('b', 's1', { rd: 0.4 }),
    run('old', 's1', { rd: 0.1, started_utc: '2026-12-01T00:00:00.000Z' }),
    run('other', 's2', { split: 'test' }),
  ]
  const answer = (posts: unknown[] = []) =>
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (init?.method === 'POST') {
        posts.push(JSON.parse(String(init.body)).detectors)
        return sse([['done', { run: run(`new-${posts.length}`, String(posts.at(-1))) }]])
      }
      if (url.endsWith('/eval/datasets')) return json([DATASET])
      if (url.endsWith('/classifier')) return json(S2_READY)
      if (url.endsWith('/eval/runs')) return json(RUNS)
      if (url.endsWith('/eval/runs/b'))
        return json({ ...REPORT, meta: { ...REPORT.meta, run_id: 'b' }, results: [{ ...REPORT.results[0], detected: true, correct: true, verdict: 'BLOCK' }] })
      return json({ ...REPORT, meta: { ...REPORT.meta, run_id: 'a' } })
    })

  it('keeps the newest comparable run of each configuration, in order', () => {
    const scope = { datasetId: 'spia-core-v1', datasetVersion: '1.0', split: 'dev', profile: 'balanced' } as const
    expect(ablationRuns(RUNS as never, scope).map((r) => r.id)).toEqual(['b', 'a'])
    const newer = run('new', 's1', { policy_version: 'balanced-2', started_utc: '2026-12-20T00:00:00.000Z' })
    expect(ablationRuns([...RUNS, newer] as never, scope).map((r) => r.id)).toEqual(['new']) // another policy version
  })

  it('runs every configuration one after another, S3 only when asked', async () => {
    const posts: unknown[] = []
    answer(posts)
    render(<LabScreen />)
    fireEvent.click(await screen.findByRole('button', { name: /Toate configurațiile/ }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).not.toHaveTextContent('numai pentru cifrele raportate') // the dev part
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rulează' }))
    await waitFor(() => expect(posts).toEqual(['s1', 's2', 's1+s2']))
  })

  it('compares two runs and lists what changed', async () => {
    answer()
    render(<LabScreen />)
    const panel = await screen.findByRole('region', { name: 'Compară cu altă rulare' })
    fireEvent.change(within(panel).getByRole('combobox'), { target: { value: 'b' } })
    expect(await within(panel).findByText('Scenarii cu alt rezultat: 1')).toBeInTheDocument()
    expect(within(panel).getByText('mai rău')).toBeInTheDocument()
  })
})
