import { isOnlyLocal } from './phone'

/** The command that tells Claude Code where Atlas is. Claude Code runs on Atlas's own computer, so
 * the address is always that computer's own, also when this page is open somewhere else. */
export function connectCommand({ hostname, port }: Pick<Location, 'hostname' | 'port'>): string {
  const own = isOnlyLocal(hostname) && port !== '' ? port : '8000'
  return `claude mcp add --transport http --scope user atlas http://127.0.0.1:${own}/mcp`
}
