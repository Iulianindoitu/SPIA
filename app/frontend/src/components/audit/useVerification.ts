import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { api, type AuditVerification } from '../../lib/api'
import { toast } from '../../lib/toast'

export function useVerification() {
  const { t } = useTranslation()
  const [result, setResult] = useState<AuditVerification | null>(null)
  const [busy, setBusy] = useState(false)
  const verify = async () => {
    setBusy(true)
    try {
      setResult(await api.verifyAudit())
    } catch {
      toast(t('errors.network'), 'danger', { key: 'network' })
    } finally {
      setBusy(false)
    }
  }
  return { result, busy, verify }
}
