import '@testing-library/jest-dom/vitest'
import { afterEach, vi } from 'vitest'
import { cleanup } from '@testing-library/react'

// jsdom has no layout or media APIs; components only call these for scrolling and sound.
Element.prototype.scrollIntoView = vi.fn()
class FakeAudioContext { state = 'running'; currentTime = 0; destination = {}; resume() { return Promise.resolve() }
  createOscillator() { return { type: '', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (x: unknown) => x, start() {}, stop() {} } }
  createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (x: unknown) => x } } }
;(globalThis as any).AudioContext = FakeAudioContext

// No test may reach the network: any fetch a test did not mock fails loudly.
globalThis.fetch = vi.fn(async (u: RequestInfo | URL) => { throw new Error(`unmocked fetch ${String(u)}`) }) as typeof fetch

afterEach(() => { cleanup(); localStorage.clear() })
