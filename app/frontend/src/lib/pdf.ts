import type { TFunction } from 'i18next'
import pdfMake from 'pdfmake/build/pdfmake'
import fonts from 'pdfmake/build/vfs_fonts'
import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces'

import { api } from './api'

pdfMake.addVirtualFileSystem(fonts)

/** One report: the frame around it (logo, date, seal of the log, page numbers) is the same. */
export interface Report {
  title: string
  /** What the figures are about: period, dataset, filters. */
  subtitle: string
  content: Content[]
}

const INK = '#1d2433'
const MUTED = '#555f73'
const LINE = '#dfe3ec'
// The shield of the application (lucide "shield-check").
const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#2563eb" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.500-1.200 6.240-2.720a1.170 1.170 0 0 1 1.520 0C14.510 3.810 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></svg>`

/** The state of the audit log when the report was made: its last hash and the check of the
 *  chain, so the report can be tied to the log it came from. */
async function seal(t: TFunction): Promise<Content> {
  const [last] = await api.auditEvents({ limit: 1 })
  const check = await api.verifyAudit()
  const { state, checkpoints, signed_through_seq: signed } = check.signatures
  const chain = check.ok ? t('audit.chainOk', { n: check.checked }) : t('pdf.chainBad', { seq: check.first_bad_seq })
  const signatures = state === 'valid' ? t('pdf.signed', { n: checkpoints, seq: signed }) : t(`pdf.sign_${state}`)
  return {
    unbreakable: true,
    margin: [0, 18, 0, 0],
    table: {
      widths: ['*'],
      body: [
        [
          {
            stack: [
              { text: t('pdf.seal'), bold: true },
              { text: `${chain} ${signatures}`, color: check.ok && state !== 'invalid' ? MUTED : '#b3261e' },
              last ? { text: `#${last.seq} · SHA-256 ${last.hash}`, fontSize: 8, color: MUTED } : '',
            ],
            margin: [6, 5, 6, 5],
          },
        ],
      ],
    },
    layout: { hLineColor: () => LINE, vLineColor: () => LINE },
  }
}

export async function makePdf(report: Report, t: TFunction, language: string): Promise<Blob> {
  const now = new Date().toLocaleString(language)
  const doc: TDocumentDefinitions = {
    info: { title: report.title, author: 'SPIA' },
    language,
    pageSize: 'A4',
    pageMargins: [40, 40, 40, 46],
    defaultStyle: { fontSize: 10, color: INK, lineHeight: 1.2 },
    styles: {
      h2: { fontSize: 13, bold: true, margin: [0, 16, 0, 6] },
      muted: { color: MUTED, fontSize: 9 },
      th: { bold: true, fillColor: '#f0f2f7' },
    },
    footer: (page, pages) => ({
      margin: [40, 14, 40, 0],
      columns: [
        { text: `SPIA · ${report.title}`, style: 'muted' },
        { text: `${page} / ${pages}`, style: 'muted', alignment: 'right' },
      ],
    }),
    content: [
      {
        columns: [
          { svg: LOGO, width: 30 },
          { stack: [{ text: report.title, fontSize: 18, bold: true }, { text: now, style: 'muted' }], width: '*' },
        ],
        columnGap: 10,
      },
      { text: report.subtitle, style: 'muted', margin: [0, 8, 0, 4] },
      ...report.content,
      await seal(t),
    ],
  }
  return pdfMake.createPdf(doc).getBlob()
}
