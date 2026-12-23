import { describe, expect, it } from 'vitest'

import { diffLines, hunks } from './diff'

const mark = { same: ' ', add: '+', del: '-' }
const show = (a: string, b: string) => diffLines(a, b).map((l) => mark[l.kind] + l.text)

describe('diffLines', () => {
  it('finds changed, added and removed lines', () => {
    expect(show('a\nb\nc\nd', 'a\nB\nc\nd\ne')).toEqual([' a', '-b', '+B', ' c', ' d', '+e'])
    expect(show('a\nb', 'b')).toEqual(['-a', ' b'])
    expect(show('x', 'x')).toEqual([' x'])
  })

  it('always rebuilds both texts', () => {
    const a = 'k: 1\nl: 2\nk: 1\n\nm: 3'
    const b = 'l: 2\nk: 1\nk: 1\nm: 4\n'
    const d = diffLines(a, b)
    expect(d.filter((l) => l.kind !== 'add').map((l) => l.text).join('\n')).toBe(a)
    expect(d.filter((l) => l.kind !== 'del').map((l) => l.text).join('\n')).toBe(b)
  })

  it('hides the long unchanged parts', () => {
    const a = Array.from({ length: 20 }, (_, i) => `l${i}`)
    const b = a.map((l, i) => (i === 3 || i === 15 ? 'new' : l))
    const h = hunks(diffLines(a.join('\n'), b.join('\n')), 1)
    expect(h.filter((l) => l === null)).toHaveLength(1)
    expect(h.filter((l) => l?.kind === 'same')).toHaveLength(4)
  })
})
