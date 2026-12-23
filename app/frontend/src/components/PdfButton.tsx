import { FileText } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { api } from '../lib/api'
import type { Report } from '../lib/pdf'
import { toast } from '../lib/toast'
import { Button } from './ui/Button'

type Reports = typeof import('../lib/reports')

/** "Export PDF". The library and the templates are loaded at the first press; the service
 *  saves the file next to the other reports and opens it. */
export function PdfButton({
  kind,
  build,
  disabled,
}: {
  kind: 'lab' | 'dashboard' | 'audit'
  build: (reports: Reports) => Report | Promise<Report>
  disabled?: boolean
}) {
  const { t, i18n } = useTranslation()
  const [busy, setBusy] = useState(false)

  async function run() {
    setBusy(true)
    try {
      const [{ makePdf }, reports] = await Promise.all([import('../lib/pdf'), import('../lib/reports')])
      const pdf = await makePdf(await build(reports), t, i18n.language)
      const { path } = await api.savePdf(kind, pdf)
      toast(t('pdf.saved', { path }), 'ok', { ms: 8000 })
    } catch {
      toast(t('pdf.failed'), 'danger')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Button size="sm" loading={busy} disabled={disabled} onClick={() => void run()} data-pdf={kind}>
      {!busy && <FileText aria-hidden size={14} />}
      {t('pdf.export')}
    </Button>
  )
}
