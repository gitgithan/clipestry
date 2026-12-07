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

const SILENCE_S = 10   // the mic stops after this many seconds without speech, so it never records for the rest of the session

export function dictate(onText: (finalText: string, interim: string) => void, onEnd: (error?: string, notice?: string) => void): (() => void) | null {
  const C = recognizer()
  if (!C) return null
  const r: Rec = new C()
  r.lang = navigator.language || 'en-US'; r.interimResults = true; r.continuous = true
  let done = ''
  let timer: ReturnType<typeof setTimeout> | undefined
  let notice: string | undefined
  let failed = false, userStop = false   // the browser may end a silent session before our timer does
  const arm = () => { clearTimeout(timer); timer = setTimeout(() => { notice = `Stopped listening after ${SILENCE_S} s of silence.`; r.stop() }, SILENCE_S * 1000) }
  r.onresult = e => {
    arm()
    let interim = ''
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript
      if (e.results[i].isFinal) done += (done && !done.endsWith(' ') ? ' ' : '') + t.trim(); else interim += t
    }
    onText(done, interim)
  }
  r.onerror = e => { failed = true; clearTimeout(timer); onEnd(e?.error === 'not-allowed' ? 'Microphone permission was denied.' : e?.error === 'no-speech' ? undefined : String(e?.error ?? 'error')) }
  r.onend = () => { clearTimeout(timer); onEnd(undefined, notice ?? (failed || userStop ? undefined : 'Stopped listening after a pause in speech.')) }
  arm()
  r.start()
  return () => { userStop = true; clearTimeout(timer); r.stop() }
}
