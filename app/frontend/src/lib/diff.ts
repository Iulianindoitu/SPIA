export interface DiffLine {
  kind: 'same' | 'add' | 'del'
  text: string
  /** Line number in the old text ('del', 'same') or in the new one ('add'). */
  line: number
}

const MAX_CELLS = 4_000_000

/** Line by line difference (longest common subsequence of the part that changed). */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split('\n')
  const b = after.split('\n')
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let end = 0
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++

  const x = a.slice(start, a.length - end)
  const y = b.slice(start, b.length - end)
  const same = (i: number): DiffLine => ({ kind: 'same', text: a[i]!, line: i + 1 })
  const del = (i: number): DiffLine => ({ kind: 'del', text: x[i]!, line: start + i + 1 })
  const add = (j: number): DiffLine => ({ kind: 'add', text: y[j]!, line: start + j + 1 })
  const out: DiffLine[] = a.slice(0, start).map((_, i) => same(i))

  if (x.length * y.length > MAX_CELLS) {
    // Two huge rewrites: shown as "all of this replaced by all of that".
    out.push(...x.map((_, i) => del(i)), ...y.map((_, j) => add(j)))
  } else {
    const w = y.length + 1
    const lcs = new Uint32Array((x.length + 1) * w)
    for (let i = x.length - 1; i >= 0; i--)
      for (let j = y.length - 1; j >= 0; j--)
        lcs[i * w + j] = x[i] === y[j] ? lcs[(i + 1) * w + j + 1]! + 1 : Math.max(lcs[(i + 1) * w + j]!, lcs[i * w + j + 1]!)
    let i = 0
    let j = 0
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) {
        out.push(same(start + i))
        i++
        j++
      } else if (i < x.length && (j >= y.length || lcs[(i + 1) * w + j]! >= lcs[i * w + j + 1]!)) out.push(del(i++))
      else out.push(add(j++))
    }
  }
  for (let i = a.length - end; i < a.length; i++) out.push(same(i))
  return out
}

/** Only the changes, with `context` unchanged lines around them; null marks skipped lines. */
export function hunks(lines: DiffLine[], context = 2): (DiffLine | null)[] {
  const keep = new Set<number>()
  lines.forEach((l, i) => {
    if (l.kind !== 'same') for (let k = i - context; k <= i + context; k++) keep.add(k)
  })
  const out: (DiffLine | null)[] = []
  lines.forEach((l, i) => {
    if (keep.has(i)) out.push(l)
    else if (out.length && out.at(-1) !== null && lines.slice(i).some((m) => m.kind !== 'same')) out.push(null)
  })
  return out
}
