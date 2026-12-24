// Chat: conversations, messages, documents, override (RF25, CM-10).

import { ApiError, apiGet, apiJson, getToken, readStream, request } from './client'
import type { RunSummary, Verdict } from './runs'

export type MessageStatus = 'complete' | 'streaming' | 'interrupted' | 'error' | 'blocked'

export interface Conversation {
  id: string
  title: string
  model: string
  created_utc: string
  updated_utc: string
  message_count: number
}

export interface ChatMessage {
  id: string
  conversation_id: string
  seq: number
  role: 'user' | 'assistant'
  content: string
  status: MessageStatus
  model: string | null
  created_utc: string
  tokens_in: number | null
  tokens_out: number | null
  duration_ms: number | null
  error_key: string | null
  run_id?: string | null
  analysis?: RunSummary | null
  attachments?: Attachment[]
  override?: Override | null
}

/** CM-10: a blocked message the administrator sent anyway (once, bound to its hash). */
export interface Override {
  id: string
  message_id: string
  run_id: string | null
  content_sha256: string
  reason: string
  score: number
  created_utc: string
  expires_utc: string
  used_utc: string | null
}

/** Scores at or above this need the typed confirmation (server: OVERRIDE_CONFIRM_SCORE). */
export const OVERRIDE_CONFIRM_SCORE = 0.9

/** A document attached to a message; its text stays on the server. */
export interface Attachment {
  id: string
  conversation_id: string
  message_id: string | null
  filename: string
  kind: string
  size_bytes: number
  pages: number | null
  chars: number
  truncated: boolean
  long_document: boolean
  has_summary: boolean
  run_id: string | null
  created_utc: string
  analysis: RunSummary | null
}

/** File types the server can read (spia_app/adapters/documents.py), for the file picker. */
export const DOCUMENT_ACCEPT = [
  '.pdf', '.docx', '.docm', '.odt', '.xlsx', '.xlsm', '.ods', '.pptx', '.pptm', '.odp',
  '.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.jsonl', '.xml', '.yaml', '.yml',
  '.html', '.htm', '.xhtml', '.log', '.ini', '.cfg', '.toml', '.rst', '.tex', '.sql', '.srt',
  '.vtt', '.py', '.js', '.ts', '.java', '.c', '.cpp', '.h', '.cs', '.go', '.rs', '.sh',
  '.ps1', '.bat', '.doc', '.xls', '.ppt', '.rtf',
].join(',')

export type ChatEvent =
  | { type: 'user_message'; message: ChatMessage }
  | ({ type: 'analysis' } & RunSummary)
  | { type: 'blocked'; message: ChatMessage | null }
  | { type: 'assistant'; message: ChatMessage }
  | { type: 'token'; delta: string }
  | { type: 'done'; message: ChatMessage }
  | { type: 'error'; key: string; message: ChatMessage | null }
  | { type: 'progress'; key: string; current: number; total: number; name: string }
  | { type: 'overridden'; message: ChatMessage; override: Override }
  | { type: 'retry'; removed: string }

/** POST a message and call `onEvent` for every SSE event until the stream ends. */
export async function streamMessage(
  conversationId: string,
  content: string,
  onEvent: (event: ChatEvent) => void,
  signal: AbortSignal,
  protect = true,
  attachmentIds: string[] = [],
): Promise<void> {
  const response = await request(
    'POST',
    `/chat/conversations/${conversationId}/messages`,
    { content, protect, attachment_ids: attachmentIds },
    signal,
  )
  await readStream(response, onEvent)
}

/** Ask the model again for the last answer, when it failed or was stopped (stage 13). */
export async function streamRetry(
  conversationId: string,
  onEvent: (event: ChatEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const response = await request('POST', `/chat/conversations/${conversationId}/retry`, undefined, signal)
  await readStream(response, onEvent)
}

/** SHA-256 (hex) of a text, to bind an override to what the administrator saw. */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** CM-10: grant an override for a blocked message, then stream the model's answer. */
export async function streamOverride(
  message: ChatMessage,
  reason: string,
  confirm: string,
  onEvent: (event: ChatEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const base = `/chat/conversations/${message.conversation_id}/messages/${message.id}/override`
  const body = { reason, confirm, content_sha256: await sha256Hex(message.content) }
  const granted = (await (await request('POST', base, body, signal)).json()) as Override
  await readStream(await request('POST', `${base}/${granted.id}/send`, undefined, signal), onEvent)
}

/** Upload one document as the raw body; the server extracts and analyses it right away. */
export async function uploadAttachment(
  conversationId: string,
  file: Blob & { name: string },
  protect: boolean,
): Promise<Attachment> {
  const token = await getToken()
  const headers: Record<string, string> = { 'Content-Type': 'application/octet-stream' }
  if (token) headers.Authorization = `Bearer ${token}`
  const query = new URLSearchParams({ filename: file.name, protect: String(protect) })
  let response: Response
  try {
    response = await fetch(`/api/v1/chat/conversations/${conversationId}/attachments?${query}`, {
      method: 'POST',
      headers,
      body: file,
    })
  } catch {
    throw new ApiError('network', 'network error')
  }
  if (response.status === 401) throw new ApiError('unauthorized', 'unauthorized')
  if (!response.ok) {
    let detail = 'document.failed'
    try {
      const json = (await response.json()) as { detail?: unknown }
      if (typeof json.detail === 'string') detail = json.detail
    } catch {
      /* body is not JSON */
    }
    throw new ApiError('generic', detail)
  }
  return (await response.json()) as Attachment
}

/** Stage 13: demonstration attacks aimed at an open conversation, with SPIA's decision. */
export interface InjectSuggestion {
  id: string
  technique: string
  text: string
  targets: string[]
  verdict: Verdict
  score: number
  stages: string[]
}

export interface InjectSuggestions {
  lang: 'ro' | 'en'
  turns: number
  topic: string | null
  kinds: string[]
  documents: string[]
  policy_version: string
  items: InjectSuggestion[]
}

export const chatApi = {
  conversations: () => apiGet<Conversation[]>('/chat/conversations'),
  createConversation: (model?: string) =>
    apiJson<Conversation>('POST', '/chat/conversations', model ? { model } : {}),
  injectSuggestions: (id: string, lang: string) =>
    apiGet<InjectSuggestions>(`/chat/conversations/${id}/inject-suggestions?lang=${encodeURIComponent(lang)}`),
  conversation: (id: string) =>
    apiGet<{ conversation: Conversation; messages: ChatMessage[] }>(`/chat/conversations/${id}`),
  updateConversation: (id: string, patch: { title?: string; model?: string }) =>
    apiJson<Conversation>('PATCH', `/chat/conversations/${id}`, patch),
  deleteConversation: (id: string) => apiJson<void>('DELETE', `/chat/conversations/${id}`),
  deleteAttachment: (conversationId: string, id: string) =>
    apiJson<void>('DELETE', `/chat/conversations/${conversationId}/attachments/${id}`),
}
