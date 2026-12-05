import { describe, expect, it } from 'vitest'

import en from '../i18n/en.json'
import ro from '../i18n/ro.json'
import { SCREENS } from '../screens/registry'

function keys(obj: object, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    v !== null && typeof v === 'object' ? keys(v as object, `${prefix}${k}.`) : [`${prefix}${k}`],
  )
}

describe('translations', () => {
  it('ro and en define exactly the same keys', () => {
    expect(keys(en).sort()).toEqual(keys(ro).sort())
  })

  it('every screen has a navigation label', () => {
    for (const screen of SCREENS) {
      expect(ro.nav).toHaveProperty(screen.id)
      expect(en.nav).toHaveProperty(screen.id)
    }
  })

  it('no translation is empty', () => {
    const values = (o: object): string[] =>
      Object.values(o).flatMap((v) => (typeof v === 'object' ? values(v as object) : [String(v)]))
    expect(values(ro).every((v) => v.trim().length > 0)).toBe(true)
    expect(values(en).every((v) => v.trim().length > 0)).toBe(true)
  })
})
