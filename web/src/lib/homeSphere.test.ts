import { describe, expect, it } from 'vitest'

import { DEFAULT_SPHERE, parseSphereSettings } from './homeSphere'

describe('parseSphereSettings', () => {
  it('falls back to the defaults for missing or broken values', () => {
    expect(parseSphereSettings(null)).toEqual(DEFAULT_SPHERE)
    expect(parseSphereSettings('not json')).toEqual(DEFAULT_SPHERE)
    expect(parseSphereSettings('{"show":"sometimes","source":"radio","on":"yes"}')).toEqual(
      DEFAULT_SPHERE,
    )
  })

  it('keeps what was chosen', () => {
    expect(parseSphereSettings('{"show":"off","source":"input","deviceId":"abc"}')).toEqual({
      show: 'off',
      source: 'input',
      deviceId: 'abc',
    })
  })

  it('reads the older choices: on or off, and Home only as shown', () => {
    expect(parseSphereSettings('{"show":"home"}').show).toBe('everywhere')
    expect(parseSphereSettings('{"on":false}').show).toBe('off')
    expect(parseSphereSettings('{"on":true}').show).toBe('everywhere')
  })
})
