/** The parts of the YouTube IFrame API we use, and the one shared loader for its script. */
export interface YTPlayer { seekTo(s: number, allowSeekAhead: boolean): void; playVideo?(): void; getCurrentTime?(): number; getDuration?(): number; destroy(): void }
export interface YTEvents { onReady?: () => void; onStateChange?: (e: { data: number }) => void; onError?: (e: { data: number }) => void }
export interface YTNamespace { Player: new (el: string | HTMLElement, opts: { videoId: string; width: string; height: string; playerVars: Record<string, number | string>; events: YTEvents }) => YTPlayer }
declare global { interface Window { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void } }

/** YouTube player states reported by onStateChange. */
export const YT_STATE = { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 } as const

let ytPromise: Promise<YTNamespace> | null = null
export function loadYT(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  if (!ytPromise) ytPromise = new Promise(res => {
    const prev = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => { prev?.(); res(window.YT!) }
    const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; document.head.appendChild(s)
  })
  return ytPromise
}
