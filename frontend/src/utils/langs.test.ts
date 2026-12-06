import { describe, expect, it } from 'vitest'
import { ALERT_LANGS, COMPARE_LANGS, langName } from './langs'

describe('langName', () => {
  it('names Chinese and Japanese in their own script, and falls back to the code', () => {
    expect(langName('zh')).toBe('中文')
    expect(langName('ja')).toBe('日本語')
    expect(langName('xx')).toBe('XX')
  })
  it('every alert and compare language has a name', () => {
    for (const c of [...ALERT_LANGS, ...COMPARE_LANGS]) expect(langName(c)).not.toBe(c.toUpperCase())
  })
})
