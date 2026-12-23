import { createPref } from './usePref'

const ON_OFF = ['on', 'off'] as const
export const notificationsPref = createPref('notifications', ON_OFF, () => 'on')
/** Off until chosen: SPIA makes no outside connection without consent (RNF10). */
export const updatesPref = createPref('updates', ON_OFF, () => 'off')
