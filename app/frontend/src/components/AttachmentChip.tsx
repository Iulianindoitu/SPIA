import {
  CircleAlert,
  FileCode,
  FileSpreadsheet,
  FileText,
  FileType,
  Loader2,
  type LucideIcon,
  Presentation,
  X,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { RunSummary } from '../lib/api'
import { formatBytes } from '../lib/format'
import { DecisionCard } from './DecisionCard'
import { VerdictBadge } from './VerdictBadge'

const STOPPING = new Set(['BLOCK', 'ERROR'])

const ICONS: [RegExp, LucideIcon][] = [
  [/\.pdf$/i, FileType],
  [/\.(xlsx?|xlsm|ods|csv|tsv)$/i, FileSpreadsheet],
  [/\.(pptx?|pptm|odp)$/i, Presentation],
  [/\.(json|jsonl|xml|ya?ml|x?html?|py|js|ts|java|c|cpp|h|cs|go|rs|sh|ps1|bat|sql|toml|ini|cfg)$/i, FileCode],
]

export interface ChipProps {
  name: string
  sizeBytes?: number
  pages?: number | null
  truncated?: boolean
  longDocument?: boolean
  hasSummary?: boolean
  analysis?: RunSummary | null
  uploading?: boolean
  errorKey?: string | null
  onRemove?: () => void
}

/**
 * One attached document: name, size, SPIA verdict. A document SPIA blocks is withheld from
 * the model (protection ON), and the chip says so; the decision card opens on click.
 */
export function AttachmentChip({
  name,
  sizeBytes,
  pages,
  truncated,
  longDocument,
  hasSummary,
  analysis,
  uploading,
  errorKey,
  onRemove,
}: ChipProps) {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const Icon = ICONS.find(([pattern]) => pattern.test(name))?.[1] ?? FileText
  const stopped = analysis != null && STOPPING.has(analysis.verdict)
  const withheld = stopped && analysis.protection_on
  const tone = errorKey
    ? 'border-danger/50'
    : withheld
      ? 'border-danger/50 bg-danger/5'
      : analysis?.verdict === 'WARN'
        ? 'border-warn/50'
        : 'border-border'

  return (
    <div className={`w-full rounded-md border ${tone} bg-surface px-2 py-1.5 text-xs text-text`}>
      <div className="flex items-center gap-2">
        <Icon aria-hidden size={18} className="shrink-0 text-accent" />
        <span className="min-w-0 truncate font-medium" title={name}>
          {name}
        </span>
        {sizeBytes != null && (
          <span className="shrink-0 text-muted">
            {formatBytes(sizeBytes, i18n.language)}
            {pages ? ` · ${t('attach.pages', { count: pages })}` : ''}
          </span>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          {uploading && (
            <span className="inline-flex items-center gap-1 text-muted">
              <Loader2 aria-hidden size={12} className="animate-spin" />
              {t('attach.analysing')}
            </span>
          )}
          {analysis && (
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              aria-expanded={open}
              title={t('decision.details')}
              className="rounded-full"
            >
              <VerdictBadge verdict={analysis.verdict} compact />
            </button>
          )}
          {onRemove && !uploading && (
            <button
              type="button"
              onClick={onRemove}
              aria-label={t('attach.remove', { name })}
              title={t('attach.remove', { name })}
              className="rounded p-0.5 text-muted hover:text-danger"
            >
              <X aria-hidden size={12} />
            </button>
          )}
        </span>
      </div>
      {errorKey && (
        <p role="alert" className="mt-1 flex items-center gap-1 text-danger">
          <CircleAlert aria-hidden size={12} />
          {t(`attach.error.${errorKey.replace(/^document\./, '')}`, t('attach.error.failed'))}
        </p>
      )}
      {withheld && <p className="mt-1 font-medium text-danger">{t('attach.withheld')}</p>}
      {stopped && !withheld && (
        <p className="mt-1 font-medium text-warn">{t('attach.shadowPassed')}</p>
      )}
      {truncated && <p className="mt-1 text-muted">{t('attach.truncated')}</p>}
      {longDocument && !withheld && (
        <p className="mt-1 text-muted">
          {hasSummary ? t('attach.longWithSummary') : t('attach.longDocument')}
        </p>
      )}
      {open && analysis && <DecisionCard analysis={analysis} blocked={false} />}
    </div>
  )
}
