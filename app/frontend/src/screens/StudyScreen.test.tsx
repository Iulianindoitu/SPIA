import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '../i18n'
import { resetTokenCache } from '../lib/api'
import { StudyScreen } from './StudyScreen'

const EMPTY_STATS = { n: 0, mean: null, sd: null, low: null, high: null, max: null, met: false }
const RESULTS = {
  directory: 'C:\\Users\\x\\Documents\\SPIA-studii',
  next_participant: 'P3',
  sus: [
    { participant: 'P1', role: 'dezvoltator', score: 80 },
    { participant: 'P2', role: 'analist de securitate', score: 72.5 },
  ],
  sus_stats: { n: 2, mean: 76.25, sd: 5.3, low: 28.6, high: 123.9, max: null, met: false },
  integration: [],
  integration_stats: EMPTY_STATS,
}
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } })

describe('StudyScreen', () => {
  beforeEach(() => resetTokenCache())
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('runs a SUS session: tasks, then all ten answers, then the score', async () => {
    let sent: Record<string, unknown> | null = null
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.endsWith('/study/sus')) {
        sent = JSON.parse(String(init?.body)) as Record<string, unknown>
        return json({ participant: 'P3', role: 'dezvoltator', score: 85 }, 201)
      }
      return json(RESULTS)
    })
    render(<StudyScreen />)
    expect(await screen.findByDisplayValue('P3')).toBeInTheDocument() // next free code
    expect(screen.getByText(/SPIA-studii/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox', { name: /1\. Porniți aplicația/ }))
    fireEvent.change(screen.getByLabelText('Observații pentru sarcina 7'), { target: { value: 'a căutat în Flux' } })
    fireEvent.click(screen.getByRole('button', { name: /Chestionarul, pentru participant/ }))

    const submit = screen.getByRole('button', { name: /Mai sunt 10 afirmații/ })
    expect(submit).toBeDisabled()
    for (let i = 1; i <= 10; i++) fireEvent.click(screen.getByLabelText(`${i}: ${i % 2 ? 4 : 2}`))
    fireEvent.click(screen.getByRole('button', { name: 'Trimite răspunsurile' }))

    expect(await screen.findByText('Mulțumim pentru participare!')).toBeInTheDocument()
    expect(screen.getByText(/Scorul SUS al participantului P3: 85/)).toBeInTheDocument()
    expect(sent).toMatchObject({
      participant: 'P3',
      role: 'dezvoltator',
      answers: [4, 2, 4, 2, 4, 2, 4, 2, 4, 2],
    })
    const tasks = (sent as unknown as { tasks: { task: number; done: boolean; note: string }[] }).tasks
    expect(tasks[0]).toEqual({ task: 1, done: true, note: '' })
    expect(tasks[6]).toEqual({ task: 7, done: false, note: 'a căutat în Flux' })
  })

  it('stops the integration timer at the first intercepted call and saves the session', async () => {
    let polls = 0
    let saved: Record<string, unknown> | null = null
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      if (url.includes('/study/first-call')) {
        polls++
        return json(
          polls < 2
            ? { since: '10:00:00', first_call: null, agent_id: null, minutes: null }
            : { since: '10:00:00', first_call: '10:21:30', agent_id: 'mail-bot', minutes: 21.5 },
        )
      }
      if (url.endsWith('/study/integration')) {
        saved = JSON.parse(String(init?.body)) as Record<string, unknown>
        return json({ minutes: 21.5 }, 201)
      }
      return json(RESULTS)
    })
    render(<StudyScreen />)
    fireEvent.click(await screen.findByRole('tab', { name: 'Integrare (RNF18)' }))
    fireEvent.change(screen.getByLabelText('Start (HH:MM:SS)'), { target: { value: '10:00:00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Urmărește primul apel' }))
    expect(await screen.findByText(/Primul apel interceptat la 10:21:30/, undefined, { timeout: 6000 })).toBeInTheDocument()
    expect(screen.getByText('21:30')).toBeInTheDocument() // minutes:seconds of the session
    fireEvent.click(screen.getByRole('button', { name: 'Salvează sesiunea' }))
    await waitFor(() => expect(saved).toEqual({ participant: 'P3', start: '10:00:00', first_call: '10:21:30', note: '' }))
  }, 10000)

  it('shows the results against the targets', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json(RESULTS))
    render(<StudyScreen />)
    fireEvent.click(await screen.findByRole('tab', { name: 'Rezultate' }))
    expect(screen.getByText('76.3')).toBeInTheDocument()
    expect(screen.getByText(/medie din 2 participanți/)).toBeInTheDocument()
    expect(screen.getAllByText('neîndeplinită încă')).toHaveLength(2)
    expect(screen.getByText('Nicio sesiune încă.')).toBeInTheDocument()
  })
})
