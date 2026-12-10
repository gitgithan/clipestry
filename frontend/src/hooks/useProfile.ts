import { useEffect, useState } from 'react'
import { api } from '../api'
import type { KState } from '../types'
import { retryAfter } from './useTextPause'
import { limitMessage } from '../utils/limits'
import { loadAbout, loadMarks, loadWhy, saveAbout, saveMarks, saveWhy } from '../utils/profile'

export interface SuggestTopic { key: string; label: string; summary?: string }

/**
 * One profile for everything, kept in this browser: marks by topic name (so Conference and Single video share them),
 * why each suggested mark was made, and what the viewer told us about themselves.
 */
export function useProfile(onLimited?: (seconds: number) => void) {
  const [marks, setMarks] = useState<Record<string, KState>>(loadMarks)
  const [about, setAboutS] = useState(loadAbout)
  const [why, setWhy] = useState<Record<string, string>>(loadWhy)
  useEffect(() => saveMarks(marks), [marks])
  useEffect(() => saveWhy(why), [why])
  const setAbout = (v: string) => { setAboutS(v); saveAbout(v) }
  const setMark = (key: string, st: KState) => {
    setMarks(m => { const n = { ...m }; if (st === 'neutral') delete n[key]; else n[key] = st; return n })
    setWhy(w => { if (!(key in w)) return w; const n = { ...w }; delete n[key]; return n })   // a hand-made choice is no longer "suggested"
  }
  /** Ask Gemini which of these topics the viewer knows or wants, from their own words; fills only unmarked topics. Throws with the server's message when today's shared capacity is used up. */
  const suggestMarks = async (topics: SuggestTopic[]): Promise<number> => {
    if (!about.trim() || !topics.length) return 0
    const r = await api<{ suggestions: { key: string; state: KState; why: string }[] }>('/api/profile/suggest', { about: about.trim(), topics: topics.slice(0, 150) })
    const wait = retryAfter(r)
    if (wait !== null) { onLimited?.(wait); return 0 }   // too many text requests: the text input pauses, nothing else is affected
    if (r.status === 429) throw new Error(limitMessage(r.data) ?? 'Suggesting marks is not available right now.')   // today's shared capacity is used up
    const sug = (r.data?.suggestions ?? []).filter(x => !marks[x.key])
    if (!sug.length) return 0
    setMarks(m => { const n = { ...m }; for (const x of sug) n[x.key] = x.state; return n })
    setWhy(w => { const n = { ...w }; for (const x of sug) n[x.key] = x.why; return n })
    return sug.length
  }
  return { marks, why, about, setAbout, setMark, suggestMarks }
}
