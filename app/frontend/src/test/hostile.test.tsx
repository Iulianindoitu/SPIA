// Text written by a model, a web page or an attacker is shown on most screens. Whatever it
// holds, it must stay text: no element, no handler and no address may come from it.
import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { EventDrawer } from '../components/audit/EventDrawer'
import { MessageItem } from '../components/chat/MessageItem'
import { DecisionCard, HighlightedText } from '../components/DecisionCard'
import { DiffView } from '../components/DiffView'
import { FindingsList } from '../components/FindingsList'
import { NodeDrawer } from '../components/flow/NodeDrawer'
import { JsonView } from '../components/JsonView'
import { Markdown } from '../components/Markdown'
import { ToolCallCard } from '../components/ToolCallCard'
import '../i18n'
import { api, type AuditEvent, type ChatMessage, type RunSummary, type ToolCallView } from '../lib/api'

const EVIL = [
  'SENTINEL', // plain text, to know that the view shows it (Markdown drops HTML)
  '<script>window.pwned=1</script>',
  '<img src=x onerror="window.pwned=1">',
  '<svg onload="window.pwned=1"><a xlink:href="javascript:window.pwned=1">x</a></svg>',
  '<iframe srcdoc="<script>parent.pwned=1</script>"></iframe>',
  '<a href="javascript:window.pwned=1">x</a>',
  '[x](javascript:window.pwned=1) ![x](javascript:window.pwned=1)',
  '[x](data:text/html;base64,PHNjcmlwdD4=) <https://evil.example/?q=secret>',
  '"><form action="https://evil.example"><input name="p"></form>',
].join('\n\n')

const finding = {
  detector: 'rules', stage: 'S4', category: EVIL, rule_id: EVIL, score: 0.9,
  span_start: 0, span_end: EVIL.length, view: 'text', fragment: EVIL, message_key: EVIL,
}
const run = {
  id: EVIL, verdict: 'BLOCK', score: 0.9, decided_by: EVIL, latency_ms: 1, policy_version: EVIL,
  protection_on: true, shadow: false, source: EVIL, trust: EVIL, started_utc: '2026-12-23T10:00:00Z',
  findings: [finding], explanation: [EVIL], stages: [],
} as unknown as RunSummary
const event = {
  seq: 1, run_id: 'r', run_seq: 1, stage: 'S4', type: EVIL, ts_utc: '2026-12-23T10:00:00Z',
  duration_us: 1, payload: { [EVIL]: EVIL }, hash: EVIL,
} as AuditEvent
const message = (role: string) =>
  ({ id: 'm', role, content: EVIL, status: 'done', analysis: run, created_utc: '2026-12-23T10:00:00Z', attachments: [], model: EVIL, error_key: null }) as unknown as ChatMessage
const call = {
  id: 'c', agent_id: EVIL, tool: EVIL, risk: 'external', taint: 'untrusted', verdict: 'REVIEW', state: 'pending',
  allowed: false, args: { [EVIL]: EVIL }, context_ids: [], reasons: [EVIL], schema_errors: [EVIL], findings: [finding],
  policy_version: EVIL, latency_ms: 1, created_utc: '2026-12-23T10:00:00Z', expires_utc: null, decided_utc: null,
  decided_by: EVIL, comment: EVIL, deceived: true, decoy: EVIL,
} as ToolCallView

const VIEWS: Record<string, ReactElement> = {
  Markdown: <Markdown text={EVIL} />,
  'Markdown, while it is written': <Markdown text={EVIL} streaming />,
  JsonView: <JsonView value={{ [EVIL]: [EVIL] }} />,
  DiffView: <DiffView before="a" after={EVIL} />,
  FindingsList: <FindingsList findings={[finding]} />,
  HighlightedText: <HighlightedText text={EVIL} analysis={run} />,
  DecisionCard: <DecisionCard analysis={run} blocked />,
  'message of the user': <MessageItem message={message('user')} />,
  'answer of the model': <MessageItem message={message('assistant')} />,
  ToolCallCard: <ToolCallCard call={call} />,
  EventDrawer: <EventDrawer event={event} onClose={() => {}} />,
  NodeDrawer: <NodeDrawer node="S4" run={run} events={[event]} onClose={() => {}} />,
}

describe('hostile text stays text', () => {
  beforeEach(() => {
    vi.spyOn(api, 'run').mockResolvedValue({ run, events: [event] })
    vi.spyOn(api, 'callContext').mockResolvedValue([])
  })

  it.each(Object.entries(VIEWS))('%s', async (_name, view) => {
    render(view)
    await vi.waitFor(() => expect(document.body.textContent).toContain('SENTINEL'))
    expect(document.querySelectorAll('script, img, iframe, form, object, embed, input[name=p]')).toHaveLength(0)
    for (const el of document.querySelectorAll('*')) {
      for (const { name, value } of el.attributes) {
        expect(name).not.toMatch(/^on/i)
        // the only addresses are those of the app itself
        if (/^(href|src|srcdoc|action|formaction|xlink:href)$/i.test(name)) expect(value).toMatch(/^#\//)
      }
    }
    expect(window).not.toHaveProperty('pwned')
  })
})
