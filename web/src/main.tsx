import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { keepAppFiles } from '@/lib/offline'
import { rememberEarlyHome } from '@/pages/HomePage'
import App from './App.tsx'
import './index.css'

const root = document.getElementById('root')
if (root === null) {
  throw new Error('root element missing')
}

/** The faces the first screen uses: body text, headings, and figures. */
const FIRST_FACES = [
  '400 1em Ubuntu',
  '500 1em Ubuntu',
  '700 1em Ubuntu',
  '500 1em "Space Grotesk"',
  '600 1em "Space Grotesk"',
  '700 1em "Space Grotesk"',
]
const FIRST_WAIT_MS = 400

/**
 * Layout stability: draw once the web fonts are in (they are bundled, so this takes a moment), so
 * text doesn't reflow and nudge the header, tabs, and dates sideways when they swap in. Home also
 * waits for its answer, already on its way (`rememberEarlyHome`). Never longer than FIRST_WAIT_MS.
 */
function readyToDraw(): Promise<unknown> {
  const fonts = 'fonts' in document ? FIRST_FACES.map((face) => document.fonts.load(face)) : []
  const ready = Promise.all([...fonts, rememberEarlyHome()]).catch(() => undefined)
  return Promise.race([ready, new Promise((resolve) => setTimeout(resolve, FIRST_WAIT_MS))])
}

keepAppFiles()

void readyToDraw().then(() => {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
})
