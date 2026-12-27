/** The browser's `caches`, as much of it as `lib/offline.ts` uses; jsdom has none. */
export function fakeCaches(): CacheStorage {
  const stores = new Map<string, Map<string, { text: string; headers: [string, string][] }>>()
  const open = async (name: string) => {
    const store = stores.get(name) ?? new Map()
    stores.set(name, store)
    const address = (request: RequestInfo | URL) =>
      new URL(request instanceof Request ? request.url : String(request), 'http://localhost').href
    return {
      match: async (request: RequestInfo) => {
        const found = store.get(address(request))
        return found && new Response(found.text, { headers: found.headers })
      },
      put: async (request: RequestInfo, response: Response) => {
        store.set(address(request), {
          text: await response.text(),
          headers: [...response.headers.entries()],
        })
      },
      delete: async (request: RequestInfo) => store.delete(address(request)),
      keys: async () => [...store.keys()].map((url) => new Request(url)),
    } as unknown as Cache
  }
  return {
    open,
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  } as unknown as CacheStorage
}
