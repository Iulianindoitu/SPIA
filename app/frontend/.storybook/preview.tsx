import type { Preview } from '@storybook/react-vite'
import { useEffect } from 'react'

import { applyAccent } from '../src/hooks/useAccent'
import i18n from '../src/i18n'
import '../src/index.css'

const choice = (title: string, items: string[]) => ({ toolbar: { title, items, dynamicTitle: true } })

const preview: Preview = {
  globalTypes: {
    theme: choice('Theme', ['light', 'dark']),
    accent: choice('Accent', ['blue', 'teal', 'indigo']),
    language: choice('Language', ['ro', 'en']),
  },
  initialGlobals: { theme: 'light', accent: 'blue', language: 'ro' },
  decorators: [
    (Story, { globals }) => {
      useEffect(() => {
        document.documentElement.classList.toggle('dark', globals.theme === 'dark')
        applyAccent(globals.accent)
        void i18n.changeLanguage(globals.language)
      }, [globals.theme, globals.accent, globals.language])
      return <Story />
    },
  ],
}
export default preview
