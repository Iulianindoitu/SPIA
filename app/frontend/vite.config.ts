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
    outDir: 'dist',
    emptyOutDir: true,
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
})
