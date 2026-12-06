/** Speech to text with the browser's built-in recognizer (Chrome, Edge, Safari). Returns null where unsupported. */
// The Web Speech recognition API is not in TypeScript's DOM types; only what we use is declared.
type RecResult = { isFinal: boolean; 0: { transcript: string } }
type RecEvent = { resultIndex: number; results: ArrayLike<RecResult> }
type Rec = { start: () => void; stop: () => void; abort: () => void; lang: string; interimResults: boolean; continuous: boolean
  onresult: ((e: RecEvent) => void) | null; onend: (() => void) | null; onerror: ((e: { error?: string }) => void) | null }
type RecCtor = new () => Rec
const recognizer = (): RecCtor | undefined => {
  const w = window as unknown as { SpeechRecognition?: RecCtor; webkitSpeechRecognition?: RecCtor }
  return w.SpeechRecognition || w.webkitSpeechRecognition
}

export const canDictate = () => typeof window !== 'undefined' && !!recognizer()

export function dictate(onText: (finalText: string, interim: string) => void, onEnd: (error?: string) => void): (() => void) | null {
  const C = recognizer()
  if (!C) return null
  const r: Rec = new C()
  r.lang = navigator.language || 'en-US'; r.interimResults = true; r.continuous = true
  let done = ''
  r.onresult = e => {
    let interim = ''
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript
      if (e.results[i].isFinal) done += (done && !done.endsWith(' ') ? ' ' : '') + t.trim(); else interim += t
    }
    onText(done, interim)
  }
  r.onerror = e => onEnd(e?.error === 'not-allowed' ? 'Microphone permission was denied.' : e?.error === 'no-speech' ? undefined : String(e?.error ?? 'error'))
  r.onend = () => onEnd()
  r.start()
  return () => r.stop()
}
