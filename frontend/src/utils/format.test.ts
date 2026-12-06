import { describe, expect, it } from 'vitest'
import { duration, mmss } from './format'

describe('mmss', () => {
  it('formats talk times as m:ss, flooring seconds', () => {
    expect(mmss(0)).toBe('0:00')
    expect(mmss(59.9)).toBe('0:59')
    expect(mmss(160)).toBe('2:40')
    expect(mmss(3725)).toBe('62:05')
  })
})

describe('duration', () => {
  it('shows seconds under 90 s, minutes below an hour, hours and minutes above', () => {
    expect(duration(45)).toBe('45 s')
    expect(duration(89.6)).toBe('90 s')
    expect(duration(90)).toBe('2 min')
    expect(duration(3000)).toBe('50 min')
    expect(duration(3900)).toBe('1h 5m')
  })
  it('shows a dash when unknown', () => {
    expect(duration(null)).toBe('—')
    expect(duration(undefined)).toBe('—')
    expect(duration(0)).toBe('—')
  })
})
