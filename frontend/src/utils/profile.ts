import type { KState } from '../types'

/** Everything personal lives in this browser: a random viewer id, your marks (by topic name) and what you told us. */
const VK = 'clipestry-viewer', MK = 'clipestry-marks', AK = 'clipestry-about', WK = 'clipestry-why'

export const viewer: string = (() => {
  let v = localStorage.getItem(VK)
  if (!v || !/^[a-z0-9]{8,24}$/.test(v)) {
    const b = new Uint8Array(8); crypto.getRandomValues(b)
    v = 'v' + Array.from(b, x => x.toString(36).padStart(2, '0')).join('').slice(0, 15)
    localStorage.setItem(VK, v)
  }
  return v
})()
/** Key for this viewer's own Gemini Live voice session on a video (never shared with other viewers). */
export const liveKey = (videoId: string) => `${viewer}.${videoId}`.slice(0, 64)

const read = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) as T : d } catch { return d } }
export const loadMarks = () => read<Record<string, KState>>(MK, {})
export const saveMarks = (m: Record<string, KState>) => localStorage.setItem(MK, JSON.stringify(m))
export const loadAbout = () => localStorage.getItem(AK) ?? ''
export const saveAbout = (s: string) => localStorage.setItem(AK, s)
export const loadWhy = () => read<Record<string, string>>(WK, {})
export const saveWhy = (m: Record<string, string>) => localStorage.setItem(WK, JSON.stringify(m))
