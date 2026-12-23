import { useTranslation } from 'react-i18next'

type Value = number | null | undefined

export function usePct() {
  const { i18n } = useTranslation()
  return (value: Value) =>
    value === null || value === undefined
      ? '—'
      : `${(value * 100).toLocaleString(i18n.language, { maximumFractionDigits: 1 })} %`
}

export function useMs() {
  const { i18n } = useTranslation()
  return (value: Value) =>
    value === null || value === undefined ? '—' : `${value.toLocaleString(i18n.language, { maximumFractionDigits: 2 })} ms`
}
