import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const enqueue = vi.fn()
vi.mock('./useVoiceQueue', () => ({
  useVoiceQueue: () => ({ speakingUid: null, speakingId: null, enqueue, skip: vi.fn(), stopAll: vi.fn(), drop: vi.fn() }),
}))
vi.mock('../api', () => ({
  api: vi.fn(async (_p: string, b: { text: string; lang: string }) => ({ ok: true, data: { text: `[${b.lang}] ${b.text}`, sig: `sig-[${b.lang}] ${b.text}` } })),
  unavailable: () => false,
}))
vi.mock('../utils/soundCues', () => ({ playCue: vi.fn(), setMuted: vi.fn() }))
import { useAlertSlot } from './useAlertSlot'

const ev = (headline: string) => ({ at_s: 1, class: 'REINFORCES_KNOWN', concept_id: 'c', headline, body: 'b', highlight_nodes: [], highlight_edges: [], headline_sig: `sig-${headline}`, body_sig: 'sig-b' }) as never   // the server signs the text it sends

describe('useAlertSlot language switch', () => {
  beforeEach(() => enqueue.mockClear())

  it('after switching back to English a replay is spoken in English, not from the old translation', async () => {
    const { result } = renderHook(() => useAlertSlot('s'))
    await act(async () => { result.current.fire(ev('Hello')) })
    await act(async () => { result.current.setLang('de') })
    await act(async () => { result.current.replay(result.current.alerts[0]) })
    expect(enqueue.mock.lastCall![0]).toMatchObject({ text: '[de] Hello', l: 'de' })
    await act(async () => { result.current.setLang('en') })
    expect(result.current.trans).toEqual({})
    await act(async () => { result.current.replay(result.current.alerts[0]) })
    expect(enqueue.mock.lastCall![0]).toMatchObject({ text: 'Hello', l: 'en' })
  })

  it('an alert re-voiced from the slot (unmute) after switching back to English is spoken in English', async () => {
    const { result } = renderHook(() => useAlertSlot('s'))
    await act(async () => { result.current.fire(ev('Hello')) })
    await act(async () => { result.current.setLang('de') })
    await act(async () => { result.current.setMuted(true) })
    await act(async () => { result.current.setLang('en') })
    enqueue.mockClear()
    await act(async () => { result.current.setMuted(false) })
    expect(enqueue.mock.lastCall![0]).toMatchObject({ text: 'Hello', l: 'en' })
  })
})

describe('useAlertSlot: text without a signature', () => {
  it('is not sent to the server to translate or speak', async () => {
    const { api } = await import('../api')
    const calls = (api as unknown as { mock: { calls: unknown[][] } }).mock.calls
    const before = calls.length
    const { result } = renderHook(() => useAlertSlot('s'))
    act(() => { result.current.fire({ ...(ev('Plain') as object), headline_sig: undefined, body_sig: undefined } as never) })
    await act(async () => { await result.current.setLang('de') })
    expect(calls.slice(before).filter(c => c[0] === '/api/translate' || c[0] === '/api/narrate')).toHaveLength(0)
  })
})
