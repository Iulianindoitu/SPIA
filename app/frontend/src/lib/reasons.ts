import { useTranslation } from 'react-i18next'

/** Explanation of one ToolGuard reason key (backend keys are language-neutral). */
export function useReason() {
  const { t } = useTranslation()
  return (key: string) => {
    const m = /^tool\.risk\.(read|write|external)\.(clean|untrusted|suspicious)$/.exec(key)
    if (m) return t('tg.risk', { risk: t(`tg.riskName.${m[1]}`), taint: t(`tg.taint.${m[2]}`) })
    return t(`tg.reason.${key.replaceAll('.', '_')}`, { defaultValue: key })
  }
}
