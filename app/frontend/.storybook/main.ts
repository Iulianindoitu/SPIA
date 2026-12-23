import type { StorybookConfig } from '@storybook/react-vite'

/** The design system, seen piece by piece: `npm run storybook`. Development only. */
const config: StorybookConfig = {
  framework: '@storybook/react-vite',
  stories: ['../src/**/*.stories.tsx'],
  core: { disableTelemetry: true, disableWhatsNewNotifications: true },
}
export default config
