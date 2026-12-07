/**
 * Your own pictures, kept in this browser only (IndexedDB, which holds a photo where
 * localStorage would run out of room): the focus image (`own`) and Home's background (`home`).
 * Nothing is sent to the server.
 */

const DB = 'atlas-focus'
const STORE = 'images'
/** Which picture: Focus → Image's own photo, or Home's background. */
export type ImageSlot = 'own' | 'home'
/** Longest side kept: sharp on a large screen, small enough to load at once. */
export const MAX_IMAGE_SIDE = 2560

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('This browser cannot keep images.'))
      return
    }
    const request = indexedDB.open(DB, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function run<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest,
): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = action(db.transaction(STORE, mode).objectStore(STORE))
      request.onsuccess = () => resolve(request.result as T)
      request.onerror = () => reject(request.error)
    })
  } finally {
    db.close()
  }
}

export async function loadOwnImage(slot: ImageSlot = 'own'): Promise<Blob | null> {
  try {
    return (await run<Blob | undefined>('readonly', (store) => store.get(slot))) ?? null
  } catch {
    return null
  }
}

export function saveOwnImage(image: Blob, slot: ImageSlot = 'own'): Promise<unknown> {
  return run('readwrite', (store) => store.put(image, slot))
}

export function clearOwnImage(slot: ImageSlot = 'own'): Promise<unknown> {
  return run('readwrite', (store) => store.delete(slot))
}

/** The size to draw an image at so its longest side is at most `max`, keeping its shape. */
export function fitWithin(width: number, height: number, max = MAX_IMAGE_SIDE) {
  const scale = Math.min(1, max / Math.max(width, height))
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

/** Shrinks a picked photo to `MAX_IMAGE_SIDE` as a JPEG before it is kept. */
export async function prepareImage(file: Blob): Promise<Blob> {
  if (typeof createImageBitmap !== 'function') return file
  const bitmap = await createImageBitmap(file)
  const size = fitWithin(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, size.width, size.height)
  bitmap.close()
  return new Promise((resolve) =>
    canvas.toBlob((blob) => resolve(blob ?? file), 'image/jpeg', 0.88),
  )
}
