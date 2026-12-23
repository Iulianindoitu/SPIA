/** Shown in the `?` window and in Settings; the keys themselves are read in hooks/useShortcuts.ts. */
export const SHORTCUTS = [
  { keys: 'Ctrl+K', text: 'palette' },
  { keys: 'Ctrl+B', text: 'sidebar' },
  { keys: 'Ctrl+1 … Ctrl+9', text: 'screens' },
  { keys: 'Ctrl+Shift+T', text: 'theme' },
  { keys: 'Ctrl+Shift+L', text: 'language' },
  { keys: 'F11', text: 'present' },
  { keys: 'Esc', text: 'close' },
  { keys: '?', text: 'help' },
] as const
