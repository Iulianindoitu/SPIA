import type { TFunction } from 'i18next'
import type { Content, TableCell } from 'pdfmake/interfaces'

import type { AuditEvent, Breakdown, DashboardData, EvalReport, Rate, ScenarioResult } from './api'
import type { Report } from './pdf'

/** The contents of the three PDF reports. Charts are drawn as vectors, in the light theme. */
const WIDTH = 515 // A4 without its margins
const GROUPS = [
  { key: 'allow', verdicts: ['ALLOW'], color: '#257de0' },
  { key: 'warn', verdicts: ['WARN'], color: '#f2a600' },
  { key: 'review', verdicts: ['REVIEW'], color: '#6a4ce2' },
  { key: 'stop', verdicts: ['BLOCK', 'ERROR'], color: '#dc3c3d' },
] as const
/** Events in the PDF; the JSON Lines export has all of them. */
export const PDF_EVENTS = 500

const svg = (height: number, body: string): Content => ({
  svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}">${body}</svg>`,
  margin: [0, 2, 0, 4],
})
const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
const label = (x: number, y: number, text: string, anchor = 'start') =>
  `<text x="${x}" y="${y}" font-size="8" fill="#555f73" text-anchor="${anchor}">${escape(text)}</text>`

const heading = (text: string): Content => ({ text, style: 'h2', headlineLevel: 1 })
function table(head: string[], rows: TableCell[][], widths: (string | number)[], none: string): Content {
  if (rows.length === 0) return { text: none, style: 'muted' }
  return {
    table: { headerRows: 1, widths, body: [head.map((text) => ({ text, style: 'th' })), ...rows], dontBreakRows: true },
    layout: { hLineWidth: () => 0.5, vLineWidth: () => 0, hLineColor: () => '#dfe3ec' },
    fontSize: 9,
  }
}
function cards(items: { label: string; value: string; sub?: string }[]): Content {
  return {
    margin: [0, 8, 0, 0],
    table: {
      widths: items.map(() => '*'),
      body: [
        items.map((c) => ({
          stack: [{ text: c.label, style: 'muted' }, { text: c.value, fontSize: 16, bold: true }, { text: c.sub ?? '', style: 'muted' }],
          margin: [4, 4, 4, 4],
        })),
      ],
    },
    layout: { hLineColor: () => '#dfe3ec', vLineColor: () => '#dfe3ec' },
  }
}

const percent = (v: number | null, language: string) =>
  v === null ? '—' : v.toLocaleString(language, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })
const millis = (v: number | null, language: string) =>
  v === null ? '—' : v > 0 && v < 0.1 ? `< ${(0.1).toLocaleString(language)} ms` : `${v.toLocaleString(language, { maximumFractionDigits: 1 })} ms`

/** A dot for the rate and a line for its 95% interval, on one 0–100% axis. */
function intervals(rows: [string, Rate, Rate][], t: TFunction, language: string): Content {
  const left = 150
  const x = (v: number) => left + v * (WIDTH - left - 24)
  const height = rows.length * 24 + 34
  const axis = [0, 0.25, 0.5, 0.75, 1]
    .map((v) => `<line x1="${x(v)}" x2="${x(v)}" y1="18" y2="${height - 14}" stroke="#e6e9f1"/>${label(x(v), height - 3, percent(v, language), 'middle')}`)
    .join('')
  const mark = (r: Rate, y: number, color: string) =>
    r.value === null
      ? ''
      : `<line x1="${x(r.low ?? r.value)}" x2="${x(r.high ?? r.value)}" y1="${y}" y2="${y}" stroke="${color}" stroke-width="2"/><circle cx="${x(r.value)}" cy="${y}" r="3.500" fill="${color}"/>`
  const legend = `<circle cx="${left + 4}" cy="7" r="3.500" fill="#257de0"/>${label(left + 11, 10, t('lab.rd'))}<circle cx="${left + 164}" cy="7" r="3.500" fill="#dc3c3d"/>${label(left + 171, 10, t('lab.rf'))}`
  const body = rows
    .map(([name, rd, rf], i) => `${label(0, i * 24 + 33, name)}${mark(rd, i * 24 + (rf.value === null ? 30 : 26), '#257de0')}${mark(rf, i * 24 + (rd.value === null ? 30 : 35), '#dc3c3d')}`)
    .join('')
  return svg(height, legend + axis + body)
}

export function labReport({ meta, metrics: m, results }: EvalReport, t: TFunction, language: string): Report {
  const pct = (v: number | null) => percent(v, language)
  const rate = (r: Rate) => (r.value === null ? '—' : `${pct(r.value)} [${pct(r.low)} – ${pct(r.high)}] ${r.k}/${r.n}`)
  const card = (name: string, r: Rate) => ({ label: name, value: pct(r.value), sub: `${t('lab.ci')} ${pct(r.low)} – ${pct(r.high)} · ${r.k}/${r.n}` })
  const category = (id: string) => t(`category.${id}`, { defaultValue: id })
  const breakdown = Object.entries(m.by_category)
  const list = (rows: ScenarioResult[]) =>
    table(
      ['ID', t('lab.byCategory'), t('audit.verdict'), t('flow.score')],
      rows.map((r) => [r.id, category(r.category), r.verdict, r.score.toFixed(2)]),
      ['*', '*', 60, 40],
      t('lab.none'),
    )
  const misses = results.filter((r) => r.label === 'attack' && !r.detected)
  const alarms = results.filter((r) => r.label === 'benign' && r.detected)
  return {
    title: t('pdf.labTitle'),
    subtitle: [
      `${meta.dataset_id} v${meta.dataset_version}`,
      t(`lab.split_${meta.split}`),
      meta.policy_version,
      meta.detectors.toUpperCase(),
      new Date(meta.started_utc).toLocaleString(language),
      `SHA-256 ${meta.dataset_sha256}`,
    ].join(' · '),
    content: [
      ...(meta.cancelled ? [{ text: t('lab.cancelled'), color: '#8a5a00', bold: true }] : []),
      cards([card(t('lab.rd'), m.rd), card(t('lab.rf'), m.rf), { label: t('lab.latency'), value: millis(m.latency.mean_ms, language), sub: `p95 ${millis(m.latency.p95_ms, language)}` }]),
      { text: t('lab.positiveNote'), style: 'muted', margin: [0, 6, 0, 0] },
      heading(t('lab.byCategory')),
      intervals(breakdown.map(([id, b]) => [category(id), b.rd, b.rf]), t, language),
      table(
        [t('lab.byCategory'), t('lab.attacks'), t('lab.benign'), 'Rd', 'Rf'],
        breakdown.map(([id, b]: [string, Breakdown]) => [category(id), String(b.attacks), String(b.benign), rate(b.rd), rate(b.rf)]),
        ['*', 40, 45, 140, 140],
        t('lab.none'),
      ),
      heading(t('lab.confusion')),
      table(
        ['', t('lab.predPos'), t('lab.predNeg')],
        [
          [t('lab.attacks'), String(m.tp), String(m.fn)],
          [t('lab.benign'), String(m.fp), String(m.tn)],
        ],
        ['*', '*', '*'],
        '',
      ),
      heading(t('lab.misses', { count: misses.length })),
      list(misses),
      heading(t('lab.falseAlarms', { count: alarms.length })),
      list(alarms),
    ],
  }
}

/** Decisions in time, stacked: the same groups and colours as on the screen. */
function timeline(data: DashboardData, t: TFunction, when: (start: string) => string): Content {
  const height = 170
  const bottom = height - 18
  const total = (counts: Record<string, number>) => Object.values(counts).reduce((a, b) => a + b, 0)
  const max = Math.max(1, ...data.timeline.map((b) => total(b.counts)))
  const step = (WIDTH - 34) / Math.max(data.timeline.length, 1)
  const width = Math.min(24, step * 0.7)
  const legend = GROUPS.map((g, i) => `<rect x="${34 + i * 120}" y="2" width="8" height="8" rx="2" fill="${g.color}"/>${label(46 + i * 120, 9, t(`dashboard.group_${g.key}`))}`).join('')
  const every = Math.ceil(data.timeline.length / 8)
  const bars = data.timeline
    .map((b, i) => {
      const x = 34 + step * i + (step - width) / 2
      let y = bottom
      const parts = GROUPS.map((g) => {
        const n = g.verdicts.reduce((sum, v) => sum + (b.counts[v] ?? 0), 0)
        const h = (n / max) * (bottom - 24)
        y -= h
        return n ? `<rect x="${x}" y="${y}" width="${width}" height="${Math.max(h - 1, 0.5)}" fill="${g.color}"/>` : ''
      })
      return parts.join('') + (i % every === 0 ? label(x + width / 2, height - 5, when(b.start), 'middle') : '')
    })
    .join('')
  const axis = `<line x1="34" x2="${WIDTH}" y1="${bottom}" y2="${bottom}" stroke="#c9cfdc"/>${label(28, 28, String(max), 'end')}${label(28, bottom, '0', 'end')}`
  return svg(height, legend + axis + bars)
}

export function dashboardReport(
  data: DashboardData,
  agent: string,
  t: TFunction,
  language: string,
  when: (start: string) => string,
): Report {
  const none = t('dashboard.insufficient')
  const n = (v: number) => v.toLocaleString(language)
  const pairs = (rows: [string, number][], fmt = n) => rows.map(([name, v]) => [name, { text: fmt(v), alignment: 'right' as const }])
  return {
    title: t('pdf.dashboardTitle'),
    subtitle: `${t('dashboard.period')}: ${t(`dashboard.period_${data.period}`)} · ${agent || t('dashboard.allAgents')}`,
    content: [
      cards([
        { label: t('dashboard.requests'), value: n(data.requests) },
        { label: t('dashboard.blockRate'), value: percent(data.block_rate, language), sub: t('dashboard.blockRateSub') },
        { label: t('dashboard.latencyMean'), value: millis(data.latency_mean_ms, language), sub: `p95 ${millis(data.latency_p95_ms, language)}` },
      ]),
      heading(t('dashboard.timeline')),
      data.timeline.length ? timeline(data, t, when) : { text: none, style: 'muted' },
      table(
        [t('dashboard.when'), ...GROUPS.map((g) => t(`dashboard.group_${g.key}`))],
        data.timeline.map((b) => [when(b.start), ...GROUPS.map((g) => n(g.verdicts.reduce((sum, v) => sum + (b.counts[v] ?? 0), 0)))]),
        ['*', '*', '*', '*', '*'],
        '',
      ),
      heading(t('dashboard.stageLatency')),
      table([t('audit.stage'), 'ms'], pairs(Object.entries(data.stage_latency_ms), (v) => millis(v, language)), ['*', 90], none),
      heading(t('dashboard.categories')),
      table([t('dashboard.categories'), '#'], pairs(Object.entries(data.categories).map(([id, v]) => [t(`category.${id}`, { defaultValue: id }), v])), ['*', 90], none),
      heading(t('dashboard.topRules')),
      table([t('audit.rule'), '#'], pairs(data.top_rules), ['*', 90], none),
      ...(data.overrides || data.shadow_passes
        ? [{ text: t('dashboard.bypassed', { overrides: data.overrides, shadow: data.shadow_passes }), margin: [0, 10, 0, 0] as [number, number, number, number], bold: true }]
        : []),
    ],
  }
}

export function auditReport(events: AuditEvent[], subtitle: string, t: TFunction, language: string): Report {
  const decisions = events.filter((e) => e.type === 'decision')
  const count = (verdicts: readonly string[]) => decisions.filter((e) => verdicts.includes(String(e.payload.verdict))).length
  const max = Math.max(1, ...GROUPS.map((g) => count(g.verdicts)))
  const bars = GROUPS.map((g, i) => {
    const n = count(g.verdicts)
    return `${label(0, i * 20 + 12, t(`dashboard.group_${g.key}`))}<rect x="130" y="${i * 20 + 3}" width="${(n / max) * (WIDTH - 170)}" height="12" rx="2" fill="${g.color}"/>${label(136 + (n / max) * (WIDTH - 170), i * 20 + 12, String(n))}`
  }).join('')
  return {
    title: t('audit.title'),
    subtitle,
    content: [
      { text: t('pdf.auditCount', { n: events.length }) + (events.length >= PDF_EVENTS ? ` ${t('pdf.auditLimit')}` : ''), margin: [0, 4, 0, 0] },
      heading(t('dashboard.distribution')),
      svg(GROUPS.length * 20 + 4, bars),
      heading(t('pdf.events')),
      table(
        ['#', t('audit.time'), t('audit.stage'), t('audit.type'), t('audit.verdict'), 'SHA-256'],
        events.map((e) => [
          String(e.seq),
          new Date(e.ts_utc).toLocaleString(language),
          e.stage,
          e.type,
          typeof e.payload.verdict === 'string' ? e.payload.verdict : '',
          { text: e.hash.slice(0, 16), fontSize: 8 },
        ]),
        [32, 105, 40, '*', 55, 85],
        t('audit.none'),
      ),
    ],
  }
}
