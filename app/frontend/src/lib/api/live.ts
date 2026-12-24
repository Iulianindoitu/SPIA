// The stream that replaces periodic questions (spia_app/services/live.py).

import type { ToolCallView } from './agents'
import { readStream, request } from './client'
import type { ProviderStatus } from './models'
import type { DemoStatus, ProtectionStatus } from './shell'

export type LiveEvent =
  | ({ type: 'protection' } & ProtectionStatus)
  | ({ type: 'demo' } & DemoStatus)
  | { type: 'approvals'; items: ToolCallView[] }
  | { type: 'providers'; items: ProviderStatus[] }
  | { type: 'log'; seq: number }

/** Follow the state of the service. Returns only when the service ends the stream. */
export async function streamLive(
  onEvent: (event: LiveEvent) => void,
  onHeard: () => void,
  signal: AbortSignal,
): Promise<void> {
  await readStream(await request('GET', '/events', undefined, signal), onEvent, onHeard)
}
