// RNF21: text contrast >= 4.5:1 (WCAG 2.1 AA) in BOTH themes, computed from the real tokens
// of index.css. Tinted backgrounds (e.g. bg-danger/10 under text-danger) are blended first.
/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

// Read from disk: the test setup turns CSS imports off (vite.config.ts, test.css = false).
// Vitest runs from app/frontend (package.json).
const css = readFileSync(join(process.cwd(), 'src', 'index.css'), 'utf-8')

function tokens(selector: string): Record<string, string> {
  const out: Record<string, string> = {}
  const re = new RegExp(`${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`, 'g')
  for (const block of css.matchAll(re)) {
    for (const m of block[1]!.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out[m[1]!] = m[2]!
  }
  return out
}

type RGB = [number, number, number]
const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB
const blend = (fg: RGB, bg: RGB, alpha: number): RGB =>
  fg.map((c, i) => Math.round(c * alpha + bg[i]! * (1 - alpha))) as RGB

function luminance([r, g, b]: RGB): number {
  const f = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}

function contrast(a: RGB, b: RGB): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

const light = tokens(':root')
const dark = { ...light, ...tokens('.dark') }
const SEMANTIC = ['ok', 'warn', 'caution', 'danger', 'review', 'neutral', 'accent'] as const

function pairs(t: Record<string, string>): [string, RGB, RGB][] {
  const c = (k: string) => rgb(t[k]!)
  const out: [string, RGB, RGB][] = []
  for (const bg of ['bg', 'surface', 'surface-2']) {
    out.push([`text on ${bg}`, c('text'), c(bg)])
    out.push([`muted on ${bg}`, c('muted'), c(bg)])
    for (const s of SEMANTIC) {
      out.push([`${s} on ${bg}`, c(s), c(bg)])
      // badges, decision cards and banners: text-x on bg-x/10 .. /15 over the page
      out.push([`${s} on ${s}/15 over ${bg}`, c(s), blend(c(s), c(bg), 0.15)])
    }
  }
  out.push(['accent-text on accent', c('accent-text'), c('accent')])
  out.push(['accent-text on accent-2 (gradient end)', c('accent-text'), c('accent-2')])
  out.push(['bg on warn (pending approvals badge)', c('bg'), c('warn')])
  return out
}

describe('RNF21 contrast (WCAG 2.1 AA)', () => {
  for (const [name, t] of [
    ['light', light],
    ['dark', dark],
  ] as const) {
    it(`every text/background pair of the ${name} theme is >= 4.5:1`, () => {
      expect(Object.keys(t).length).toBeGreaterThan(10)
      const failing = pairs(t)
        .map(([label, fg, bg]) => [label, Number(contrast(fg, bg).toFixed(2))] as const)
        .filter(([, ratio]) => ratio < 4.5)
      expect(failing).toEqual([])
    })
  }

  it('computes the reference values correctly', () => {
    expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 1)
    expect(contrast([119, 119, 119], [255, 255, 255])).toBeCloseTo(4.48, 1)
  })
})
