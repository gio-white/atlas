import { describe, expect, it } from 'vitest'

import { connectCommand } from './claude'

describe('connectCommand', () => {
  it('gives the address on Atlas’s own computer', () => {
    const at = (hostname: string, port: string) => connectCommand({ hostname, port })
    expect(at('localhost', '8123')).toMatch(/ http:\/\/127\.0\.0\.1:8123\/mcp$/)
    // Through Tailscale the page's address is not one Claude Code should use.
    expect(at('laptop.tail1234.ts.net', '')).toMatch(/ http:\/\/127\.0\.0\.1:8000\/mcp$/)
  })
})
