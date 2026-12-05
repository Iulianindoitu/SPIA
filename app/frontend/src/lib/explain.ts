/** Backend explanation key → i18n key (the backend sends stable, language-neutral keys). */
export function explainKey(key: string): string {
  if (key.startsWith('finding.s0.')) return `explain.s0.${key.slice('finding.s0.'.length)}`
  if (key.startsWith('input.invalid.')) {
    return `explain.input.invalidDetail.${key.slice('input.invalid.'.length)}`
  }
  return `explain.${key}`
}
