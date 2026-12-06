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
