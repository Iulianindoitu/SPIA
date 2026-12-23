import { render } from '@testing-library/react'
import type { ComponentType } from 'react'
import { describe, expect, it } from 'vitest'

import '../../i18n'

const components = Object.keys(import.meta.glob('./*.tsx')).filter((p) => !/\.(stories|test)\./.test(p))
const stories = import.meta.glob<Record<string, unknown>>('./*.stories.tsx', { eager: true })
// Modal and Drawer are shown together, as the two forms of Overlay.
const SHARED: Record<string, string> = { './Modal.tsx': './Overlay.tsx', './Drawer.tsx': './Overlay.tsx' }

describe('design system stories', () => {
  it.each(components)('%s has a story', (path) => {
    expect(stories).toHaveProperty([(SHARED[path] ?? path).replace('.tsx', '.stories.tsx')])
  })

  it.each(Object.entries(stories))('%s renders', (_path, { default: _meta, ...all }) => {
    for (const Story of Object.values(all) as ComponentType[]) render(<Story />)
    expect(document.body).not.toBeEmptyDOMElement()
  })
})
