import { describe, expect, it } from 'vitest'

import { DEFAULT_SPHERE, parseSphereSettings } from './homeSphere'

describe('parseSphereSettings', () => {
  it('falls back to the defaults for missing or broken values', () => {
    expect(parseSphereSettings(null)).toEqual(DEFAULT_SPHERE)
    expect(parseSphereSettings('not json')).toEqual(DEFAULT_SPHERE)
    expect(parseSphereSettings('{"mode":"disco","source":"radio","on":"yes"}')).toEqual(
      DEFAULT_SPHERE,
    )
  })

  it('keeps what was chosen', () => {
    expect(
      parseSphereSettings('{"on":false,"mode":"voice","source":"input","deviceId":"abc"}'),
    ).toEqual({ on: false, mode: 'voice', source: 'input', deviceId: 'abc' })
  })
})
