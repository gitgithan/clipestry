/** Speech to text with the browser's built-in recognizer (Chrome, Edge, Safari). Returns null where unsupported. */
type Rec = { start: () => void; stop: () => void; abort: () => void; lang: string; interimResults: boolean; continuous: boolean
  onresult: ((e: any) => void) | null; onend: (() => void) | null; onerror: ((e: any) => void) | null }

export const canDictate = () => typeof window !== 'undefined' && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)

export function dictate(onText: (finalText: string, interim: string) => void, onEnd: (error?: string) => void): (() => void) | null {
  const C = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
  if (!C) return null
  const r: Rec = new C()
  r.lang = navigator.language || 'en-US'; r.interimResults = true; r.continuous = true
  let done = ''
  r.onresult = (e: any) => {
    let interim = ''
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript
      if (e.results[i].isFinal) done += (done && !done.endsWith(' ') ? ' ' : '') + t.trim(); else interim += t
    }
    onText(done, interim)
  }
  r.onerror = (e: any) => onEnd(e?.error === 'not-allowed' ? 'Microphone permission was denied.' : e?.error === 'no-speech' ? undefined : String(e?.error ?? 'error'))
  r.onend = () => onEnd()
  r.start()
  return () => r.stop()
}
