import type { IncomingMessage, ServerResponse } from 'node:http'
import { fileURLToPath, URL } from 'node:url'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const API = 'http://127.0.0.1:8000'
const API_UNREACHABLE = 'API is not reachable. Start it with atlas serve.'
const apiPrefixes = [
  '/areas',
  '/ambitions',
  '/chapters',
  '/metrics',
  '/habits',
  '/freezes',
  '/goals',
  '/milestones',
  '/side-quests',
  '/entries',
  '/views',
  '/screen',
  '/updates',
  '/slips',
  '/sleep',
  '/tasks',
  '/time-blocks',
  '/journal',
  '/library',
  '/export',
  '/import',
  '/calendars',
  '/challenges',
  '/challenge-catalog',
  '/captures',
  '/capture-items',
  '/notes',
]

function headerValue(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value.join(',')
  return value ?? ''
}

function isDocumentRequest(req: IncomingMessage): boolean {
  const dest = headerValue(req.headers['sec-fetch-dest'])
  const accept = headerValue(req.headers.accept)
  return dest === 'document' || accept.includes('text/html')
}

function isServerResponse(res: unknown): res is ServerResponse {
  return typeof res === 'object' && res !== null && 'writeHead' in res
}

function proxy() {
  return {
    target: API,
    bypass(req: IncomingMessage) {
      // Google's sign-in comes back to this URL as a page load: the API must answer it.
      if (req.url?.startsWith('/calendars/google/callback')) return undefined
      if (isDocumentRequest(req)) return '/index.html'
    },
    configure(proxyServer: {
      on: (event: 'error', listener: (...args: unknown[]) => void) => void
    }) {
      proxyServer.on('error', (_err: unknown, _req: unknown, res: unknown) => {
        if (isServerResponse(res) && !res.headersSent) {
          res.writeHead(502, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ detail: API_UNREACHABLE }))
        }
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    proxy: Object.fromEntries(apiPrefixes.map((prefix) => [prefix, proxy()])),
  },
  test: {
    environment: 'node',
    // Lets a test read the stylesheet itself (`lib/brand.test.ts`).
    css: { include: /index\.css/ },
    setupFiles: ['./src/test/setup.ts'],
  },
})
