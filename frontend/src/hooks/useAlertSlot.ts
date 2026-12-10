import { useRef, useState } from 'react'
import { api, unavailable } from '../api'
import type { AlertItem, ProactiveEvent } from '../types'
import { playCue, setMuted as setCuesMuted } from '../utils/soundCues'
import { emptySlot, shownBy, slotReducer, type SlotAction, type SlotState } from './alertSlot'
import { useVoiceQueue } from './useVoiceQueue'

type Translation = { headline: string; body: string; headline_sig?: string; body_sig?: string }

/**
 * The copilot's alerts and voice for one talk. One alert at a time sits in a fixed slot; new alerts wait in a queue and
 * the next takes the slot when the voice has finished the current one, or (muted) when you press Next or ×.
 * Everything else is history. The slot logic itself is the pure `slotReducer`; this hook adds sound, voice and translation.
 * All callbacks read the latest state through refs, so a stale closure (an interval, a pending fetch) is harmless.
 */
export function useAlertSlot(sid: string) {
  const [state, setState] = useState<SlotState>(emptySlot)
  const stateRef = useRef(state)
  const [muted, setMutedS] = useState(false)
  const mutedRef = useRef(false)
  const [lang, setLangS] = useState('en')
  const langRef = useRef('en')
  const [trans, setTrans] = useState<Record<number, Translation>>({})
  const transRef = useRef<Record<number, Translation>>({})
  const [translating, setTranslating] = useState(false)
  const [transOff, setTransOff] = useState(false)
  const uid = useRef(0)
  const sidRef = useRef(sid); sidRef.current = sid

  const voice = useVoiceQueue(sid, u => dispatch({ type: 'spoken', uid: u }))
  const say = (a: AlertItem) => {
    const x = langRef.current === 'en' ? undefined : transRef.current[a.uid]
    voice.enqueue({ uid: a.uid, text: x ? x.headline : a.headline, sig: x ? x.headline_sig : a.headline_sig, l: langRef.current, cid: a.concept_id, slot: true })
  }
  /** Apply a slot transition; an alert that just took the slot is voiced (unless muted). */
  function dispatch(a: SlotAction) {
    const prev = stateRef.current, next = slotReducer(prev, a)
    stateRef.current = next; setState(next)
    const shown = shownBy(prev, next)
    if (shown && !mutedRef.current) say(shown)
  }

  /** The server translates only text it wrote, so it needs the signature it gave; without one the text stays as it is. */
  const translateOne = async (text: string, sig: string | undefined, l: string): Promise<{ text: string; sig?: string }> => {
    if (!sig) return { text }
    const r = await api<{ text: string; sig?: string }>('/api/translate', { text, sig, lang: l })
    if (unavailable(r)) setTransOff(true)
    return r.ok && r.data?.text ? { text: r.data.text, sig: r.data.sig } : { text }
  }
  const translateAlerts = async (list: AlertItem[], l: string) => {
    if (l === 'en') { transRef.current = {}; setTrans({}); return }   // the copy used for speech must go too
    setTranslating(true)
    const out: Record<number, Translation> = {}
    await Promise.all(list.map(async a => {
      const [h, b] = await Promise.all([translateOne(a.headline, a.headline_sig, l), translateOne(a.body, a.body_sig, l)])
      out[a.uid] = { headline: h.text, body: b.text, headline_sig: h.sig, body_sig: b.sig }
    }))
    transRef.current = { ...transRef.current, ...out }
    setTrans(t => ({ ...t, ...out })); setTranslating(false)
  }

  /** A new alert: its sound now, then the slot (at once if you asked for it, `now`) or the queue. */
  const fire = (ev: ProactiveEvent, now = false) => {
    playCue(ev.class)
    const item: AlertItem = { ...ev, uid: ++uid.current }
    const s = stateRef.current.slot
    if (now && s && !s.done) voice.skip()   // you asked for this one: the current alert goes to history
    dispatch({ type: 'fire', item, now })
    if (langRef.current !== 'en') void translateAlerts([item], langRef.current)
  }
  const next = () => { voice.skip(); dispatch({ type: 'next' }) }
  const dismiss = (u: number) => {
    if (stateRef.current.slot?.uid === u) voice.skip(); else voice.drop(u)
    dispatch({ type: 'dismiss', uid: u })
  }
  const clear = () => { voice.stopAll(); dispatch({ type: 'clear' }) }
  const stop = () => { voice.stopAll(); dispatch({ type: 'stop' }) }
  const reset = () => { dispatch({ type: 'reset' }); voice.stopAll() }
  const leaveSaid = () => dispatch({ type: 'leaveSaid' })
  const setMuted = (m: boolean) => {
    setMutedS(m); setCuesMuted(m); mutedRef.current = m
    if (m) voice.skip()
    else { const s = stateRef.current.slot; const a = s && !s.done ? stateRef.current.items[s.uid] : undefined; if (a) say(a) }
  }
  const setLang = (l: string) => { setLangS(l); langRef.current = l; void translateAlerts(stateRef.current.alerts, l) }
  /** "Hear it again": voice any alert, slot or history, without moving the slot. */
  const replay = (a: AlertItem) => {
    if (mutedRef.current) return
    const x = langRef.current === 'en' ? undefined : transRef.current[a.uid]
    voice.enqueue({ uid: a.uid, text: x ? x.headline : a.headline, sig: x ? x.headline_sig : a.headline_sig, l: langRef.current, cid: a.concept_id })
  }

  return {
    alerts: state.alerts, slot: state.slot, queue: state.queue, muted, lang, trans, translating, canTranslate: !transOff,
    speakingUid: voice.speakingUid, speakingId: voice.speakingId,
    fire, next, dismiss, clear, stop, reset, leaveSaid, setMuted, setLang, replay,
  }
}
