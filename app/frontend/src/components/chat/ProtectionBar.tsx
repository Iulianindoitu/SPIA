import { EyeOff, Shield, ShieldHalf } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Tooltip } from '../ui/Tooltip'

const STAGES = ['S0', 'S1', 'S2', 'S3', 'S4', 'S5'] as const

interface Props {
  protect: boolean
  /** S2 is missing, loading or failed: only the rules work. */
  reduced: boolean
  disabled: boolean
  onToggle: () => void
}

/** Above the message box: the protection switch and the layers a message goes through. A layer
 *  that does not work now is crossed out, so the row never promises more than it does. */
export function ProtectionBar({ protect, reduced, disabled, onToggle }: Props) {
  const { t } = useTranslation()
  const Icon = !protect ? EyeOff : reduced ? ShieldHalf : Shield
  const tone = !protect
    ? 'protect-off border-caution/60 text-caution'
    : reduced
      ? 'border-warn/60 bg-warn/10 text-warn'
      : 'protect-on border-ok/50 bg-ok/10 text-ok'
  return (
    <div className="mx-auto mb-2 flex max-w-3xl flex-wrap items-center gap-x-3 gap-y-1">
      <button
        type="button"
        role="switch"
        aria-checked={protect}
        aria-label={t('protection.toggle')}
        onClick={onToggle}
        disabled={disabled}
        className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-0.5 text-xs font-semibold whitespace-nowrap transition-colors ${tone}`}
      >
        <Icon aria-hidden size={13} />
        {t('protection.label')}: {t(!protect ? 'protection.off' : reduced ? 'protection.onReduced' : 'protection.on')}
      </button>
      <Tooltip
        text={
          <span className="block space-y-1">
            {STAGES.map((s) => (
              <span key={s} className="block">
                <strong>{s}</strong> {t(`stage.${s}`)}
                {s === 'S2' && reduced && ` (${t('stage.inactive')})`}
              </span>
            ))}
            {!protect && <span className="block font-semibold">{t('stage.shadow')}</span>}
          </span>
        }
      >
        <span tabIndex={0} role="note" aria-label={t('stage.label')} className="flex items-center gap-1 rounded text-xs text-muted">
          {STAGES.map((s, i) => (
            <span key={s} className="flex items-center gap-1">
              {i > 0 && <span aria-hidden>→</span>}
              <span className={s === 'S2' && reduced ? 'text-warn line-through' : 'font-medium'}>{s}</span>
            </span>
          ))}
        </span>
      </Tooltip>
    </div>
  )
}
