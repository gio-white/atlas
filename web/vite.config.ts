import { readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { fileURLToPath, URL } from 'node:url'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

const API = 'http://127.0.0.1:8000'
const API_UNREACHABLE = "Couldn't reach Atlas. Start it with cargo atlas serve."
const apiPrefixes = [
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
  '/sleep',
  '/health',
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
  '/phone',
  '/claude',
  '/areas',
  '/area-links',
  '/season-presets',
  '/seasons',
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

/** The faces `src/main.tsx` waits for before the first paint (FIRST_FACES there). */
const FIRST_FONTS =
  /(ubuntu-latin-(400|500|700)|space-grotesk-latin-(500|600|700))-normal-.*\.woff2$/

/** Asks for the first screen's fonts with the page itself. Without it the browser finds them only
 * after the stylesheet has arrived, one round trip later, and the first paint waits for them. */
function preloadFirstFonts(): Plugin {
  return {
    name: 'preload-first-fonts',
    transformIndexHtml: {
      order: 'post',
      handler: (_html, { bundle }) =>
        Object.keys(bundle ?? {})
          .filter((file) => FIRST_FONTS.test(file))
          .map((file) => ({
            tag: 'link',
            attrs: {
              rel: 'preload',
              as: 'font',
              type: 'font/woff2',
              crossorigin: '',
              href: `/${file}`,
            },
            injectTo: 'head',
          })),
    },
  }
}

const BUILD = Date.now().toString(36)

/** Fonts for alphabets Atlas is not written in, and the older format, are left to the network. */
const NOT_KEPT = /(cyrillic|greek|vietnamese)|\.woff$/

/** Writes `service-worker.js` beside the page, with every file the app needs to open and this
 * build's name in it: a new build is a new worker, which fetches its own files. */
function serviceWorker(): Plugin {
  return {
    name: 'service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const assets = Object.keys(bundle).filter(
        (file) => file.startsWith('assets/') && !NOT_KEPT.test(file),
      )
      const files = ['/', ...assets.map((file) => `/${file}`)]
      const source = readFileSync(new URL('./src/service-worker.js', import.meta.url), 'utf8')
      this.emitFile({
        type: 'asset',
        fileName: 'service-worker.js',
        source: source.replace('__FILES__', JSON.stringify(files)).replace('__BUILD__', BUILD),
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), preloadFirstFonts(), serviceWorker()],
  // Names this build, so an answer an older one kept on the device is not opened
  // (`src/lib/viewCache.ts`).
  define: { __BUILD_ID__: JSON.stringify(BUILD) },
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
