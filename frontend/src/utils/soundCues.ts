import type { EventClass } from '../types'

let ctx: AudioContext | null = null
let muted = false
export const setMuted = (m: boolean) => { muted = m }

function getCtx(): AudioContext | null {
  try {
    if (!ctx) ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)()
    if (ctx.state === 'suspended') void ctx.resume()
    return ctx
  } catch { return null }
}
// Resume AudioContext on the first user gesture (browser autoplay policy)
if (typeof window !== 'undefined') {
  const unlock = () => { getCtx(); window.removeEventListener('pointerdown', unlock) }
  window.addEventListener('pointerdown', unlock)
}

function tone(c: AudioContext, freq: number, start: number, dur: number, type: OscillatorType, gain: number, slideTo?: number) {
  const o = c.createOscillator(), g = c.createGain()
  o.type = type
  o.frequency.setValueAtTime(freq, start)
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, start + dur)
  g.gain.setValueAtTime(0.0001, start)
  g.gain.exponentialRampToValueAtTime(gain, start + 0.015)
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur)
  o.connect(g).connect(c.destination)
  o.start(start); o.stop(start + dur + 0.05)
}

export const CUES: Record<EventClass, { label: string; desc: string; play: (c: AudioContext) => void }> = {
  // warm, soft major-third confirmation
  REINFORCES_KNOWN: { label: 'Familiar ground', desc: 'warm confirmation', play: c => {
    const t = c.currentTime
    tone(c, 392, t, 0.5, 'sine', 0.18); tone(c, 493.9, t + 0.09, 0.55, 'sine', 0.16); tone(c, 587.3, t + 0.18, 0.7, 'triangle', 0.08)
  } },
  // two-tone alternating square-ish alert
  UPDATES_PRIOR_BELIEF: { label: 'Where it came from', desc: 'two-tone alert', play: c => {
    const t = c.currentTime
    tone(c, 740, t, 0.18, 'square', 0.07); tone(c, 554, t + 0.2, 0.18, 'square', 0.07)
    tone(c, 740, t + 0.42, 0.18, 'square', 0.07); tone(c, 554, t + 0.62, 0.3, 'square', 0.07)
  } },
  // bright rising sparkle arpeggio
  WANT_TO_LEARN_HIT: { label: 'You wanted this', desc: 'bright discovery', play: c => {
    const t = c.currentTime
    ;[784, 1046.5, 1318.5, 1568].forEach((f, i) => tone(c, f, t + i * 0.07, 0.45, 'triangle', 0.12))
    tone(c, 2093, t + 0.3, 0.5, 'sine', 0.05)
  } },
  // low descending caution
  LEGACY_SUPERSEDED: { label: 'Legacy superseded', desc: 'low caution', play: c => {
    const t = c.currentTime
    tone(c, 196, t, 0.55, 'sawtooth', 0.09, 130.8); tone(c, 146.8, t + 0.15, 0.7, 'sine', 0.2, 98)
  } },
}

export function playCue(cls: EventClass, force = false) {
  if (muted && !force) return
  const c = getCtx()
  if (c) CUES[cls]?.play(c)
}
