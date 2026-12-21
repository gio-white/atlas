import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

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
  '400 1em "Space Mono"',
]
const FONT_WAIT_MS = 400

/**
 * Layout stability: paint once the web fonts are in (they are bundled, so this takes a moment),
 * and never wait more than FONT_WAIT_MS, so text doesn't reflow and nudge the header, tabs, and
 * dates sideways when the fonts swap in.
 */
function fontsReady(): Promise<unknown> {
  if (!('fonts' in document)) return Promise.resolve()
  const loaded = Promise.all(FIRST_FACES.map((face) => document.fonts.load(face))).catch(
    () => undefined,
  )
  return Promise.race([loaded, new Promise((resolve) => setTimeout(resolve, FONT_WAIT_MS))])
}

void fontsReady().then(() => {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
})
