const TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g

interface Token {
  text: string
  className?: string
}

/** Splits pretty-printed JSON into coloured pieces; joined, they are exactly the input. */
export function jsonTokens(json: string): Token[] {
  const out: Token[] = []
  let at = 0
  for (const m of json.matchAll(TOKEN)) {
    if (m.index > at) out.push({ text: json.slice(at, m.index) })
    const [all, string, colon, word] = m
    if (string && colon) out.push({ text: string, className: 'font-semibold text-accent' }, { text: colon })
    else out.push({ text: all, className: string ? 'text-ok' : word ? 'text-review' : 'text-caution' })
    at = m.index + all.length
  }
  if (at < json.length) out.push({ text: json.slice(at) })
  return out
}
