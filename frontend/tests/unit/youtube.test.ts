import { describe, expect, it } from 'vitest'
import { loadYT } from '../../src/utils/youtube'

describe('loadYT', () => {
  it('resolves from onYouTubeIframeAPIReady once, and reuses window.YT afterwards', async () => {
    const p = loadYT()
    expect(document.querySelectorAll('script[src*="iframe_api"]')).toHaveLength(1)
    const yt = { Player: class {} }
    ;(window as any).YT = yt
    window.onYouTubeIframeAPIReady!()
    expect(await p).toBe(yt)
    expect(await loadYT()).toBe(yt)
    expect(document.querySelectorAll('script[src*="iframe_api"]')).toHaveLength(1)
  })
})
