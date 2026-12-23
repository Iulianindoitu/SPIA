import { useTranslation } from 'react-i18next'

import type { PolicyView, Verdict } from '../lib/api'
import { Tooltip } from './ui/Tooltip'
import { VerdictBadge } from './VerdictBadge'

const RISKS = ['read', 'write', 'external'] as const
const TAINTS = ['clean', 'untrusted', 'suspicious'] as const

const CELL: Record<Verdict, string> = {
  ALLOW: 'border-allow-border bg-allow-bg',
  WARN: 'border-warn-border bg-warn-bg',
  REVIEW: 'border-review-border bg-review-bg',
  BLOCK: 'border-block-border bg-block-bg',
  ERROR: 'border-error-border bg-error-bg',
}

/** Risk × context (RF13, RF17) as a heat map: the colour is the decision, its name is always
 *  written too, and each cell explains itself on hover or keyboard focus. */
export function PolicyMatrix({ policy }: { policy: PolicyView }) {
  const { t } = useTranslation()
  const names = (risk: string) => policy.tools.filter((x) => x.risk === risk).map((x) => x.name)
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-lg table-fixed border-separate border-spacing-1 text-sm">
        <thead>
          <tr className="text-xs text-muted">
            <td className="w-1/5" />
            {TAINTS.map((x) => (
              <th key={x} scope="col" className="px-2 py-1 font-medium">
                {t(`tg.taint.${x}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {RISKS.map((r) => (
            <tr key={r}>
              <th scope="row" className="pr-2 text-left font-medium">
                {t(`tg.riskName.${r}`)}
              </th>
              {TAINTS.map((x) => {
                const v = policy.tool_decisions[r]?.[x]
                if (!v)
                  return (
                    <td key={x} className="text-center text-muted">
                      —
                    </td>
                  )
                const tools = names(r)
                return (
                  <td key={x} className={`h-14 rounded-md border text-center ${CELL[v]}`}>
                    <Tooltip
                      text={
                        <>
                          <strong className="block">{t('tg.risk', { risk: t(`tg.riskName.${r}`), taint: t(`tg.taint.${x}`) })}</strong>
                          <span className="mt-1 block">{t(`policies.cell_${v}`)}</span>
                          <span className="mt-1 block opacity-80">
                            {tools.length ? t('policies.cellTools', { tools: tools.join(', ') }) : t('policies.cellNoTools')}
                          </span>
                        </>
                      }
                    >
                      <span tabIndex={0} data-cell={`${r}-${x}`} className="rounded-md px-3 py-2">
                        <VerdictBadge verdict={v} compact />
                      </span>
                    </Tooltip>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
