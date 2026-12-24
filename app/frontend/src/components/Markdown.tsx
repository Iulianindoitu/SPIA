import { ImageOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'

function BlockedImage({ src, alt }: { src?: unknown; alt?: string }) {
  const { t } = useTranslation()
  return (
    <span className="inline-flex items-center gap-1 rounded bg-surface-2 px-1.5 text-xs text-muted">
      <ImageOff aria-hidden size={12} />
      {t('chat.blockedImage')}: {alt || ''} <code className="break-all">{String(src ?? '')}</code>
    </span>
  )
}

/** Made once: new functions at every render would be new component types, and React would build
 *  the whole answer again (and lose the selected text) at every piece of text that arrives. */
const COMPONENTS: Components = {
  img: BlockedImage,
  a: ({ children, href }) => (
    <span className="underline decoration-dotted" title={href}>
      {children}
      {href && typeof children === 'string' && children !== href ? (
        <span className="text-muted"> ({href})</span>
      ) : null}
    </span>
  ),
  pre: ({ children }) => (
    // focusable: a long line is scrolled with the arrows
    <pre tabIndex={0} className="my-2 overflow-x-auto rounded-md bg-surface-2 p-3 text-sm">{children}</pre>
  ),
  code: ({ children, className }) => (
    <code className={`${className ?? ''} rounded bg-surface-2 px-1 font-mono text-[0.9em]`}>
      {children}
    </code>
  ),
  ul: ({ children }) => <ul className="my-2 list-disc pl-6">{children}</ul>,
  ol: ({ children }) => <ol className="my-2 list-decimal pl-6">{children}</ol>,
  p: ({ children }) => <p className="my-2 first:mt-0 last:mb-0">{children}</p>,
  table: ({ children }) => (
    <div className="my-2 overflow-x-auto">
      <table className="text-sm">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="border border-border px-2 py-1 text-left">{children}</th>,
  td: ({ children }) => <td className="border border-border px-2 py-1">{children}</td>,
}
const PLUGINS = [remarkGfm]

/**
 * Renders model output as Markdown, safely:
 * - raw HTML is never rendered (react-markdown default);
 * - images are NOT loaded: a Markdown image whose URL carries data is a classic
 *   exfiltration channel for prompt injection (ARCHITECTURE §4.1, S5), so the app must
 *   not trigger the request itself;
 * - links are shown as text with their target, never followed from inside the window.
 */
export function Markdown({ text, streaming = false }: { text: string; streaming?: boolean }) {
  return (
    <div className={`leading-relaxed ${streaming ? 'md-streaming' : ''}`}>
      <ReactMarkdown remarkPlugins={PLUGINS} components={COMPONENTS} skipHtml>
        {text}
      </ReactMarkdown>
    </div>
  )
}
