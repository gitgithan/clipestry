// Gemini Live over WebSocket (/ws/live). Streams PCM16 24kHz through Web Audio, gap-free.
// Any failure flips mode to 'tts' (HTTP /api/narrate) so callers fall back to the existing routes.
export type VoiceMode = 'live' | 'tts' | 'browser'

let ws: WebSocket | null = null
let sid = ''
let ready: Promise<boolean> | null = null
let failed = false
let mode: VoiceMode = 'tts'
let ctx: AudioContext | null = null
let playHead = 0
let sources: AudioBufferSourceNode[] = []
let chain: Promise<unknown> = Promise.resolve()
let pending: { onFrame: (m: any) => void; resolve: (ok: boolean) => void } | null = null
const subs = new Set<(m: VoiceMode) => void>()

export const getMode = () => mode
export function setMode(m: VoiceMode) { if (m !== mode) { mode = m; subs.forEach(f => f(m)) } }
export function onMode(f: (m: VoiceMode) => void) { subs.add(f); return () => { subs.delete(f) } }

function connect(session: string): Promise<boolean> {
  if (failed) return Promise.resolve(false)
  if (ws && ws.readyState <= 1 && sid === session && ready) return ready
  sid = session
  ready = new Promise<boolean>(res => {
    try {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws'
      const s = new WebSocket(`${proto}://${location.host}/ws/live?session_id=${encodeURIComponent(session)}`)
      ws = s
      s.onmessage = ev => {
        const m = JSON.parse(ev.data)
        if (m.type === 'ready') { setMode('live'); res(true); return }
        if (m.type === 'error') { failed = true; setMode('tts'); res(false); pending?.resolve(false); pending = null; return }
        if (pending) { pending.onFrame(m); if (m.type === 'done') { pending.resolve(true); pending = null } }
      }
      s.onerror = () => { failed = true; res(false) }
      s.onclose = () => { if (ws === s) ws = null; ready = null; pending?.resolve(false); pending = null; res(false) }
    } catch { failed = true; res(false) }
  })
  return ready
}

function playPcm(b64: string, rate: number) {
  ctx ??= new AudioContext({ sampleRate: rate })
  if (ctx.state === 'suspended') void ctx.resume()
  const bin = atob(b64); const n = bin.length >> 1
  const buf = ctx.createBuffer(1, n, rate); const ch = buf.getChannelData(0)
  for (let i = 0; i < n; i++) { let v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8); if (v & 0x8000) v -= 0x10000; ch[i] = v / 32768 }
  const src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination)
  playHead = Math.max(playHead, ctx.currentTime + 0.03)
  src.start(playHead); playHead += buf.duration
  sources.push(src); src.onended = () => { sources = sources.filter(x => x !== src) }
}

/** True once all scheduled live audio has finished playing. */
export const liveIdle = () => !ctx || ctx.currentTime >= playHead - 0.05

/** Silence everything now: scheduled audio, frames still streaming in (socket is dropped), and queued requests. */
export function stopLive() {
  sources.forEach(s => { try { s.stop() } catch { /* ended */ } }); sources = []; playHead = 0
  chain = Promise.resolve()
  if (pending) {
    const p = pending; pending = null
    const s = ws; ws = null; ready = null
    try { s?.close() } catch { /* already closed */ }
    p.resolve(false)
  }
}

function request(msg: object, onFrame: (m: any) => void): Promise<boolean> {
  const run = () => new Promise<boolean>(resolve => {  // serialized: one in-flight request per socket
    if (!ws || ws.readyState !== 1) return resolve(false)
    pending = { onFrame, resolve }
    ws.send(JSON.stringify(msg))
  })
  const p = chain.then(run, run)
  chain = p
  return p
}

/** Speak via Live. Resolves true if audio played; false => caller should fall back to HTTP/browser TTS. */
export async function liveSay(session: string, text: string, lang = 'en'): Promise<boolean> {
  if (!(await connect(session))) return false
  let got = false
  const ok = await request({ type: 'say', text, lang }, m => { if (m.type === 'audio') { got = true; playPcm(m.pcm_b64, m.sample_rate || 24000) } })
  return ok && got
}

/** Translate via Live translate; null => use /api/translate. */
export async function liveTranslate(session: string, text: string, lang: string): Promise<string | null> {
  if (!(await connect(session))) return null
  let out = ''
  const ok = await request({ type: 'translate', text, lang }, m => { if (m.type === 'text') out += m.text })
  return ok && out ? out : null
}

export function liveContext(session: string, items: unknown[]) {
  if (ws && ws.readyState === 1 && sid === session) ws.send(JSON.stringify({ type: 'context', items }))
}
