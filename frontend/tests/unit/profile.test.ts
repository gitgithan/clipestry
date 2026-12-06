import { describe, expect, it } from 'vitest'
import { loadMarks, saveMarks, loadWhy, saveWhy, loadAbout, saveAbout, liveKey, viewer } from '../../src/utils/profile'
import { normKey } from '../../src/types'

describe('profile kept in this browser', () => {
  it('marks are stored by topic name, so any talk with that topic shares them', () => {
    saveMarks({ [normKey('Amazon Bedrock!')]: 'want' })
    expect(localStorage.getItem('clipestry-marks')).toBe('{"amazon bedrock":"want"}')
    expect(loadMarks()[normKey('amazon  BEDROCK')]).toBe('want')
  })
  it('why and about round-trip; bad JSON falls back to empty', () => {
    saveWhy({ k: 'because' }); expect(loadWhy()).toEqual({ k: 'because' })
    saveAbout('I run Kafka'); expect(loadAbout()).toBe('I run Kafka')
    localStorage.setItem('clipestry-marks', '{oops'); expect(loadMarks()).toEqual({})
  })
  it('the live voice key is per viewer and video', () => {
    expect(viewer).toMatch(/^[a-z0-9]{8,24}$/)
    expect(liveKey('abc')).toBe(`${viewer}.abc`)
  })
})
