import { CircleHelp, type LucideIcon, Shield, ShieldHalf, ShieldOff } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { ProtectionStatus } from '../lib/api'
import { TOGGLE_PROTECTION } from '../lib/events'
import { setChatProtection, useProtection } from '../lib/protection'
import { toast } from '../lib/toast'
import { Button } from './ui/Button'
import { Modal } from './ui/Modal'

const LOOK: Record<ProtectionStatus['level'] | 'unknown', { icon: LucideIcon; className: string }> = {
  protected: { icon: Shield, className: 'border-ok/50 bg-ok/10 text-ok' },
  reduced: { icon: ShieldHalf, className: 'border-warn/60 bg-warn/10 text-warn' },
  chat_unprotected: { icon: ShieldOff, className: 'border-warn/60 bg-warn/10 text-warn' },
  off: { icon: ShieldOff, className: 'border-danger/60 bg-danger/10 text-danger' },
  unknown: { icon: CircleHelp, className: 'border-danger/60 bg-danger/10 text-danger' },
}

/** Top bar: the protection level on every screen. A click pauses the chat's protection, after a
 *  confirmation; resuming is immediate, because it is the safe direction. The agents' protection
 *  is switched only from Policies (demonstration mode), so "off" leads there. */
export function ProtectionToggle() {
  const { t } = useTranslation()
  const { status, failed } = useProtection()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const act = useRef(() => {})
  useEffect(() => {
    const onAsk = () => act.current()
    window.addEventListener(TOGGLE_PROTECTION, onAsk)
    return () => window.removeEventListener(TOGGLE_PROTECTION, onAsk)
  }, [])
  useEffect(() => {
    act.current = onClick
  })

  const level = status?.level ?? 'unknown'
  const { icon: Icon, className } = LOOK[level]
  const set = async (on: boolean) => {
    setBusy(true)
    const done = await setChatProtection(on)
    setBusy(false)
    setAsking(false)
    if (!done) toast(t('errors.generic'), 'danger', { key: 'protection' })
  }
  function onClick() {
    if (busy || level === 'unknown') return
    if (level === 'off') window.location.hash = '#/policies'
    else if (level === 'chat_unprotected') void set(true)
    else setAsking(true)
  }
  if (!status && !failed) return <div className="skeleton h-7 w-28" />

  return (
    <>
      <button
        type="button"
        onClick={onClick}
        disabled={busy || level === 'unknown'}
        title={t(`topbar.protectionHint_${level}`)}
        className={`ui-interactive inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold whitespace-nowrap ${className}`}
      >
        <Icon aria-hidden size={14} />
        {t('protection.label')}: {t(`topbar.protection_${level}`)}
      </button>
      <Modal
        open={asking}
        onClose={() => setAsking(false)}
        title={t('topbar.pauseTitle')}
        footer={
          <>
            <Button data-autofocus onClick={() => setAsking(false)}>
              {t('ui.cancel')}
            </Button>
            <Button variant="danger" loading={busy} onClick={() => void set(false)}>
              {t('topbar.pause')}
            </Button>
          </>
        }
      >
        {t('topbar.pauseBody')}
      </Modal>
    </>
  )
}
