/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// In development the UI runs in a normal browser. The proxy forwards /api to the local
// SPIA service and attaches the UI token server-side, so the token never reaches the page.
const backend = process.env.SPIA_BACKEND_URL ?? 'http://127.0.0.1:8765'
const uiToken = process.env.SPIA_UI_TOKEN ?? ''

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: backend,
        changeOrigin: true,
        headers: uiToken ? { Authorization: `Bearer ${uiToken}` } : {},
      },
    },
  },
  build: {
    // Only the PDF library is larger than the usual 500 kB; it is loaded on the first "Export PDF".
    chunkSizeWarningLimit: 1800,
    outDir: 'dist',
    emptyOutDir: true,
    assetsInlineLimit: 0, // the CSP (default-src 'self') refuses data: fonts
    rolldownOptions: {
      output: {
        // Libraries in their own chunks: they change rarely (better caching) and no chunk
        // passes the 500 kB warning, which check.ps1 treats as a failure.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            // Only the dashboard needs these; they load with its charts.
            {
              name: 'charts',
              test: /node_modules[\\/](recharts|victory-vendor|d3-[a-z-]+|internmap|@reduxjs|redux|redux-thunk|react-redux|reselect|immer|es-toolkit|eventemitter3|decimal\.js-light|tiny-invariant)[\\/]/,
            },
            // The YAML editor, only for the Policies screen.
            { name: 'editor', test: /node_modules[\\/](@codemirror|@lezer|style-mod|w3c-keyname|crelt|@marijn)[\\/]/ },
            // Only "Export PDF" needs it, fonts included.
            { name: 'pdf', test: /node_modules[\\/]pdfmake[\\/]/ },
            // Only the chat renders Markdown, and only Ctrl+K needs the palette.
            {
              name: 'markdown',
              test: /node_modules[\\/](react-markdown|remark-[a-z-]+|rehype-[a-z-]+|micromark[a-z-]*|mdast-[a-z-]+|hast-[a-z-]+|unist-[a-z-]+|unified|vfile[a-z-]*|property-information|markdown-table|decode-named-character-reference|(space|comma)-separated-tokens|style-to-(js|object)|inline-style-parser|estree-util-[a-z-]+|devlop|bail|trough|zwitch|ccount|longest-streak|escape-string-regexp|trim-lines|html-url-attributes)[\\/]/,
            },
            {
              name: 'palette',
              test: /node_modules[\\/](cmdk|@radix-ui|react-remove-scroll[a-z-]*|react-style-singleton|use-callback-ref|use-sidecar|aria-hidden|get-nonce)[\\/]/,
            },
            { name: 'vendor', test: /node_modules/ },
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
})
