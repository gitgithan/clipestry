import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useProfile } from '../../src/hooks/useProfile'

const reply = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })) as unknown as typeof fetch
const topics = [{ key: 'kafka', label: 'Kafka', summary: '' }]

afterEach(() => { localStorage.clear() })

describe('Suggest marks when the server refuses', () => {
  it('a rate limit pauses the text input and marks nothing', async () => {
    globalThis.fetch = reply(429, { detail: { code: 'rate', message: 'Too many requests too quickly.', retry_after_s: 120 } })
    const limited = vi.fn()
    const { result } = renderHook(() => useProfile(limited))
    act(() => result.current.setAbout('I run Kafka'))
    let n = -1
    await act(async () => { n = await result.current.suggestMarks(topics) })
    expect(n).toBe(0); expect(limited).toHaveBeenCalledWith(120)
  })
  it("today's shared capacity being used up gives the server's own message", async () => {
    globalThis.fetch = reply(429, { detail: { code: 'suggest_budget', message: "Today's shared capacity for suggesting marks is used up.", retry_after_s: 3600 } })
    const limited = vi.fn()
    const { result } = renderHook(() => useProfile(limited))
    act(() => result.current.setAbout('I run Kafka'))
    await act(async () => { await expect(result.current.suggestMarks(topics)).rejects.toThrow('suggesting marks is used up') })
    expect(limited).not.toHaveBeenCalled()    // the rest of the text input keeps working
  })
})
