import { describe, expect, it } from 'vitest'
import { limitMessage } from '../../src/utils/limits'

describe('limitMessage', () => {
  it('returns the server message of a typed limit', () => {
    expect(limitMessage({ detail: { code: 'parse_budget', message: 'Today is used up.', retry_after_s: 100 } })).toBe('Today is used up.')
  })
  it('is null for anything that is not a typed limit', () => {
    expect(limitMessage(null)).toBeNull()
    expect(limitMessage({ detail: 'plain text' })).toBeNull()
    expect(limitMessage({ detail: [{ msg: 'bad' }] })).toBeNull()
  })
})

import { explain, parseFailReason } from '../../src/utils/limits'

describe('explain', () => {
  it('prefers the server message and says what did not happen', () => {
    expect(explain({ status: 429, data: { detail: { code: 'parse_budget', message: 'Resets in about 5 hours.' } } }, 'Parsing did not start.')).toBe('Parsing did not start. Resets in about 5 hours.')
  })
  it('never shows a bare status code: every failure says why and what to do', () => {
    for (const status of [0, 404, 422, 500, 503]) {
      const m = explain({ status, data: null }, 'It did not work.', { unused: true })
      expect(m.startsWith('It did not work. ')).toBe(true)
      expect(m.length).toBeGreaterThan(50)
      expect(m).not.toMatch(/^\W*\(?\d{3}\)?\W*$/)
    }
  })
  it('only claims nothing was used for refusals that happen before any work', () => {
    expect(explain({ status: 0, data: null }, 'X.', { unused: true })).toContain('Nothing was used.')
    expect(explain({ status: 500, data: null }, 'X.', { unused: true })).not.toContain('Nothing was used')
  })
})

describe('parseFailReason', () => {
  it('turns technical job errors into plain words', () => {
    expect(parseFailReason('live parse fell back to fixture: x')).toContain('Gemini could not read this video')
    expect(parseFailReason('Video unavailable')).toContain('private or unavailable')
    expect(parseFailReason(null)).toContain('press Parse to try again')
  })
})
