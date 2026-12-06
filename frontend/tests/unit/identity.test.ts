import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api, captureDeveloperToken, identityHeaders } from '../../src/api'

beforeEach(() => { localStorage.clear(); history.replaceState(null, '', '/') })

describe('browser identity', () => {
  it('makes one random id, keeps it, and sends it on every call', async () => {
    const a = identityHeaders()['X-Client-Id']
    expect(a).toMatch(/^[0-9a-f-]{36}$/)
    expect(identityHeaders()['X-Client-Id']).toBe(a)
    let sent: Headers | Record<string, string> | undefined
    globalThis.fetch = vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => { sent = init?.headers as Record<string, string>; return { ok: true, status: 200, json: async () => ({}) } as Response }) as typeof fetch
    await api('/api/x'); expect((sent as Record<string, string>)['X-Client-Id']).toBe(a)
  })
  it('sends no developer token for a normal visitor', () => { expect(identityHeaders()['X-Dev-Token']).toBeUndefined() })
  it('keeps the token from /#dev=<token> and removes it from the address bar', () => {
    history.replaceState(null, '', '/#dev=abc123')
    captureDeveloperToken()
    expect(identityHeaders()['X-Dev-Token']).toBe('abc123')
    expect(location.hash).toBe('')
  })
})
