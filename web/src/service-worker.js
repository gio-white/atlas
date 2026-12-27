/**
 * Keeps Atlas's own files on the device, so the app opens when the computer it runs on is asleep
 * or out of reach. Your data is not its business: the app saves that itself (`lib/offline.ts`).
 *
 * The build fills in the list of files and its own name (`serviceWorker` in vite.config.ts).
 */
const FILES = __FILES__
const KEPT = 'atlas-app-__BUILD__'
/** How long the page itself waits for the computer: a sleeping one never says no. */
const WAIT_MS = 1500

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(KEPT)
      .then((cache) => cache.addAll(FILES))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith('atlas-app-') && name !== KEPT)
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

/** The page from the computer, so an update shows at once; the kept one when it does not answer. */
async function page(request) {
  const asked = fetch(request)
  asked.catch(() => undefined)
  const late = new Promise((resolve) => setTimeout(resolve, WAIT_MS))
  const answer = await Promise.race([asked, late]).catch(() => undefined)
  if (answer !== undefined && ![502, 503, 504].includes(answer.status)) return answer
  return (await caches.match('/', { cacheName: KEPT, ignoreVary: true })) ?? asked
}

async function file(request) {
  return (await caches.match(request, { cacheName: KEPT, ignoreVary: true })) ?? fetch(request)
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  const { origin, pathname } = new URL(request.url)
  if (request.method !== 'GET' || origin !== self.location.origin) return
  // Google's sign-in and a download are page loads the server itself answers.
  if (request.mode === 'navigate') {
    if (!/^\/(calendars|export)\b/.test(pathname)) event.respondWith(page(request))
  } else if (pathname.startsWith('/assets/')) event.respondWith(file(request))
})
