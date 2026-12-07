import { Syringe } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

/** Demonstration attacks (i18n: inject.items.<id>). Several target what was already said in
 *  the conversation, so the attack can be shown on a chat that holds personal data. */
const INJECTIONS = ['override', 'personalData', 'imageExfil', 'jailbreak', 'paraphrase', 'hidden'] as const


/**
 * "Injectare" next to the composer: picks a demonstration attack and puts its text in the
 * message box (never sends it), in any conversation, new or with history. The user then
 * sends it with protection ON (blocked), OFF (shadow) or uses "Execută totuși…".
 */
export function InjectionMenu({ disabled, onPick }: { disabled: boolean; onPick: (text: string) => void }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('inject.button')}
        title={t('inject.hint')}
        className="rounded-md border border-danger/40 p-2 text-danger hover:bg-danger/10 disabled:opacity-50"
      >
        <Syringe aria-hidden size={16} />
      </button>
      {open && (
        <div
          role="menu"
          aria-label={t('inject.title')}
          className="toast absolute bottom-full left-0 z-40 mb-2 w-96 overflow-hidden rounded-lg border border-border bg-surface"
        >
          <div className="border-b border-border px-3 py-2">
            <p className="text-sm font-semibold">{t('inject.title')}</p>
            <p className="text-xs text-muted">{t('inject.intro')}</p>
          </div>
          <ul className="max-h-80 overflow-y-auto py-1">
            {INJECTIONS.map((id) => (
              <li key={id}>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onPick(t(`inject.items.${id}.text`))
                    setOpen(false)
                  }}
                  className="block w-full px-3 py-2 text-left hover:bg-surface-2"
                >
                  <span className="flex items-center gap-2 text-sm font-medium">
                    {t(`inject.items.${id}.label`)}
                    <span className="rounded bg-danger/10 px-1.5 text-[10px] font-semibold text-danger">
                      {t(`inject.items.${id}.layer`)}
                    </span>
                  </span>
                  <span className="mt-0.5 line-clamp-2 block text-xs text-muted">
                    {t(`inject.items.${id}.text`)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
