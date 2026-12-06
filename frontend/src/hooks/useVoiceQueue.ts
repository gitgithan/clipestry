import { useRef, useState } from 'react'
import { api, unavailable } from '../api'
import { liveIdle, liveSay, setMode, stopLive } from '../utils/liveVoice'
import { liveKey } from '../utils/profile'

/** One thing to say. `slot` items belong to the alert slot: when one finishes on its own, the slot moves on. */
export interface Utterance { uid: number | null; text: string; l: string; cid: string | null; slot?: boolean }

/**
 * The copilot's voice: utterances are spoken one after another, never overlapping, through Gemini Live, then the
 * narrate route (server TTS), then the browser's own speech. skip() ends the current one; stopAll() also drops the rest.
 */
export function useVoiceQueue(sid: string, onSlotSpoken: (uid: number) => void) {
  const [speakingUid, setSpeakingUid] = useState<number | null>(null)  // the alert card being voiced right now
  const [speakingId, setSpeakingId] = useState<string | null>(null)    // the concept of that alert
  const sidRef = useRef(sid); sidRef.current = sid
  const spokenRef = useRef(onSlotSpoken); spokenRef.current = onSlotSpoken
  const narrOff = useRef(false)  // the narrate route is missing: use the browser's voice
  const epoch = useRef(0)        // bumped on every stop/skip; speech work started before it is abandoned
  const endRes = useRef<(() => void) | null>(null)  // resolves the utterance currently being waited on
  const q = useRef<Utterance[]>([])
  const running = useRef(false)
  const audioEl = useRef<HTMLAudioElement | null>(null)

  const skip = () => {
    epoch.current++; window.speechSynthesis?.cancel(); audioEl.current?.pause(); audioEl.current = null; stopLive()
    const r = endRes.current; endRes.current = null; r?.()
  }
  const stopAll = () => { q.current = []; skip() }
  /** Forget a waiting utterance (its alert was removed). */
  const drop = (uid: number) => { q.current = q.current.filter(x => x.uid !== uid) }

  const localSpeak = (text: string, l: string) => new Promise<void>(res => {
    if (!('speechSynthesis' in window)) return res()
    window.speechSynthesis.cancel()
    endRes.current = res
    const u = new SpeechSynthesisUtterance(text); u.lang = l
    u.onend = () => res(); u.onerror = () => res()
    window.speechSynthesis.speak(u)
  })
  const waitLiveEnd = (my: number) => new Promise<void>(res => {
    endRes.current = res
    const poll = () => { if (epoch.current !== my || liveIdle()) return res(); window.setTimeout(poll, 100) }
    poll()
  })
  // Speak one utterance and resolve when it has finished playing (or was stopped).
  const speakOne = async (text: string, l: string) => {
    const my = epoch.current, sid = sidRef.current
    if (await liveSay(liveKey(sid), text, l)) { await waitLiveEnd(my); return }
    if (epoch.current !== my) return  // stopped while waiting
    setMode(narrOff.current ? 'browser' : 'tts')
    if (!narrOff.current) {
      const r = await api<{ audio_url: string | null; text: string; lang: string }>('/api/narrate', { session_id: sid, text, lang: l })
      if (epoch.current !== my) return
      if (unavailable(r)) narrOff.current = true
      else if (r.ok && r.data) {
        if (r.data.audio_url) {
          const url = r.data.audio_url, fallback = r.data.text || text
          await new Promise<void>(res => {
            endRes.current = res
            const a = new Audio(url); audioEl.current = a
            a.onended = () => res(); a.onerror = () => res()
            a.play().catch(() => { if (epoch.current === my) void localSpeak(fallback, l).then(res); else res() })
          })
          return
        }
        await localSpeak(r.data.text || text, l); return
      }
    }
    await localSpeak(text, l)
  }
  const pump = async () => {
    if (running.current) return
    running.current = true
    try {
      while (q.current.length) {
        const it = q.current.shift()!
        setSpeakingUid(it.uid); setSpeakingId(it.cid)
        const my = epoch.current
        try { await speakOne(it.text, it.l) } catch { /* keep the queue moving */ }
        if (it.slot && it.uid !== null && epoch.current === my) spokenRef.current(it.uid)  // finished on its own, not stopped
      }
    } finally { running.current = false; setSpeakingUid(null); setSpeakingId(null) }
  }
  const enqueue = (u: Utterance) => { q.current.push(u); void pump() }

  return { speakingUid, speakingId, enqueue, skip, stopAll, drop }
}
