import { useState } from 'react'

import { api, ApiError, type Attachment, uploadAttachment } from '../lib/api'

export const MAX_CHARS = 20_000 // RF40
const MAX_FILE_BYTES = 100 * 1024 * 1024 // SPIA_DOC_MAX_BYTES default; the server re-checks
export const MAX_ATTACHMENTS = 10

/** A document chosen in the composer: uploading, analysed (attachment) or refused (error). */
export interface PendingDoc {
  key: string
  name: string
  size: number
  attachment?: Attachment
  errorKey?: string
}

const forget = (doc: PendingDoc) => {
  if (doc.attachment) void api.deleteAttachment(doc.attachment.conversation_id, doc.attachment.id).catch(() => {})
}

/** The documents that will go with the next message. */
export function useChatDocuments() {
  const [pending, setPending] = useState<PendingDoc[]>([])

  /** Each file is analysed as soon as it is uploaded (`protect`: the chat's switch). */
  const upload = async (conversationId: string, files: File[], protect: boolean) => {
    const fresh = files.map((file) => ({
      key: `${file.name}-${file.size}-${Math.random().toString(36).slice(2)}`,
      name: file.name,
      size: file.size,
      errorKey: file.size > MAX_FILE_BYTES ? 'document.too_large' : undefined,
    }))
    setPending((prev) => [...prev, ...fresh])
    await Promise.all(
      files.map(async (file, i) => {
        const doc = fresh[i]!
        if (doc.errorKey) return
        let update: Partial<PendingDoc>
        try {
          update = { attachment: await uploadAttachment(conversationId, file, protect) }
        } catch (err) {
          update = { errorKey: err instanceof ApiError ? err.message : 'document.failed' }
        }
        setPending((prev) => prev.map((d) => (d.key === doc.key ? { ...d, ...update } : d)))
      }),
    )
  }

  return {
    pending,
    uploading: pending.some((d) => !d.attachment && !d.errorKey),
    upload,
    remove: (doc: PendingDoc) => {
      setPending((prev) => prev.filter((d) => d.key !== doc.key))
      forget(doc)
    },
    /** Not sent: the service forgets them too. */
    discard: () => {
      pending.forEach(forget)
      setPending([])
    },
    /** Sent: they belong to the message now. */
    clear: () => setPending([]),
  }
}
