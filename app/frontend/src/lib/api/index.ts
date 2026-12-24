// Client for the local SPIA service, by domain. Everything is imported from here, and the
// calls are members of one object, so a test can replace any of them.

import { agentsApi } from './agents'
import { chatApi } from './chat'
import { labApi } from './lab'
import { modelsApi } from './models'
import { runsApi } from './runs'
import { shellApi } from './shell'

export * from './agents'
export * from './chat'
export { ApiError, apiGet, resetTokenCache } from './client'
export * from './lab'
export * from './live'
export * from './models'
export * from './runs'
export * from './shell'

export const api = { ...shellApi, ...chatApi, ...runsApi, ...modelsApi, ...agentsApi, ...labApi }
