// Everything the app talks to, faked in the browser: the API (page.route),
// the YouTube IFrame API (window.YT), the Lang Compare players (same fake), speechSynthesis and Audio.
// Nothing leaves the machine: any other request is aborted.
import { expect, type Page, type Route } from '@playwright/test'
import graph from '../fixtures/graph.json' with { type: 'json' }
import conference from '../fixtures/conference.json' with { type: 'json' }
import compare from '../fixtures/compare.json' with { type: 'json' }

export type Ev = { class: string; concept_id: string; headline: string; body: string; at_s: number; highlight_nodes: string[]; highlight_edges: string[]; headline_sig?: string; body_sig?: string }
const ev = (cls: string, concept_id: string, at_s: number, headline: string): Ev =>
  ({ class: cls, concept_id, at_s, headline, body: `${headline}. More detail here.`, highlight_nodes: [concept_id], highlight_edges: [], headline_sig: 'sig-h', body_sig: 'sig-b' })

/** The trigger behind each timeline dot (id as App.seekItem builds it). */
export const TRIGGER_EVENTS: Record<string, Ev> = {
  'rk:c2': ev('REINFORCES_KNOWN', 'c2', 60, 'You know Event Sourcing'),
  'ub:l1': ev('UPDATES_PRIOR_BELIEF', 'c2', 70, 'Event Sourcing came from a paper'),
  'ls:s1': ev('LEGACY_SUPERSEDED', 'c3', 160, 'Bedrock replaces hand-built hosting'),
  'wl:c4': ev('WANT_TO_LEARN_HIT', 'c4', 260, 'You wanted Agent Guardrails'),
}
export const PLAY_EVENTS = {
  late: ev('WANT_TO_LEARN_HIT', 'c5', 400, 'Trainium is coming up'),
  early: ev('UPDATES_PRIOR_BELIEF', 'c1', 20, 'Serverless has a history'),
  mid: ev('LEGACY_SUPERSEDED', 'c3', 200, 'Old hosting is gone'),
}
export const LONG_ANALOGY = 'Think of it like the Kafka cluster you already run: '.repeat(12)

export interface Ctl {
  /** Events returned, one per playback tick, while the video plays. */
  playback: Ev[]
  ticks: { t: number; simulate: boolean; trigger?: string }[]
  narrated: string[]
  /** Bodies of the catalog calls and scans the page made. */
  scans: { video_ids: string[]; max_new?: number }[]; requests: string[]; feedback: Record<string, unknown>[]; resolves: string[]; ranks: { about: string; talks: { id: string; title: string }[] }[]
}
/** The conference catalog API: the list, each conference's detail, what a pasted link resolves to, and the ranking (null = fail). */
export interface CatalogMock { list: unknown; details: Record<string, unknown>; resolve?: (url: string) => unknown; rank?: (body: { about: string; talks: { id: string; title: string }[] }) => Record<string, string> | null }
interface Opts { catalog?: CatalogMock; conference?: boolean; compare?: boolean; marks?: Record<string, string>; analogyMs?: number }

const json = (route: Route, data: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) })

export async function setup(page: Page, o: Opts = {}): Promise<Ctl> {
  const ctl: Ctl = { playback: [], ticks: [], narrated: [], scans: [], requests: [], feedback: [], resolves: [], ranks: [] }
  await page.addInitScript(({ marks }) => {
    if (!localStorage.getItem('__seeded')) {
      localStorage.setItem('__seeded', '1'); localStorage.setItem('howto-hidden', '1')
      if (marks) localStorage.setItem('clipestry-marks', JSON.stringify(marks))
    }
    // YouTube IFrame API: a player whose clock the test sets (window.__player.t); __lag makes seekTo report the old time.
    const w = window as any
    // Per-video knobs (set with ytConfig before the page loads): delay = ms before onReady, never = onReady never fires, refuseFirst = the first playVideo after ready is ignored.
    // w.__players[videoId] is the fake player; w.__player is the last one created (Single video has just one).
    w.__players = {}
    w.YT = { Player: class {
      // Like YouTube, calls made before onReady are dropped (counted in dropped); __readyDelay (ms) holds onReady back for every player.
      o: any; t = 0; seeks: number[] = []; plays = 0; dropped = 0; ready = false; state = -1; refused = false; frozen = false
      constructor(el: any, o: any) {
        this.o = o; w.__player = this; w.__players[o.videoId] = this
        const node = typeof el === 'string' ? document.getElementById(el) : el
        if (node) node.textContent = 'fake player'
        if (w.__ytCfg?.advance) setInterval(() => { if (this.state === 1 && !this.frozen) this.t += 0.25 }, 250)
        const cfg = (w.__ytCfg ?? {}) as any, vid = o.videoId
        if (cfg.never?.includes(vid)) return
        setTimeout(() => { this.ready = true; o.events.onReady?.({ target: this }) }, cfg.delay?.[vid] ?? w.__readyDelay ?? 10)
      }
      seekTo(s: number) { if (!this.ready) { this.dropped++; return } this.seeks.push(s); if (!w.__lag) this.t = s }
      getCurrentTime() { return this.t }
      getDuration() { return 600 }
      playVideo() {
        if (!this.ready) { this.dropped++; return }
        this.plays++
        const cfg = (w.__ytCfg ?? {}) as any
        if (cfg.refuseFirst?.includes(this.o.videoId) && !this.refused) { this.refused = true; return }
        // stall: the first N starts of this video stay in buffering with a frozen clock; the (N+1)th plays
        if (this.plays <= (cfg.stall?.[this.o.videoId] ?? 0)) { this.frozen = true; this.state = 3; this.o.events.onStateChange?.({ data: 3 }); return }
        this.frozen = false; this.state = 1; this.o.events.onStateChange?.({ data: 1 })
      }
      pauseVideo() { this.state = 2; this.o.events.onStateChange?.({ data: 2 }) }
      destroy() {}
    } }
    // speechSynthesis: an utterance "plays" until the test calls __speech.finish().
    const sp: any = { spoken: [] as string[], current: null, pending: false, paused: false, speaking: false,
      speak(u: any) { this.spoken.push(u.text); this.current = u }, cancel() { this.current = null },
      getVoices() { return [] }, pause() {}, resume() {}, addEventListener() {}, removeEventListener() {} }
    Object.defineProperty(window, 'speechSynthesis', { value: sp, configurable: true })
    w.__speech = { get spoken() { return sp.spoken }, get busy() { return !!sp.current },
      finish() { const u = sp.current; sp.current = null; u?.onend?.(new Event('end')) } }
    w.Audio = class { onended: any = null; onerror: any = null; play() { setTimeout(() => this.onended?.(), 0); return Promise.resolve() } pause() {} }
  }, { marks: o.marks })

  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url())
    if (url.hostname !== '127.0.0.1') return route.abort()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const p = url.pathname, body = req.postDataJSON?.() ?? {}
    if (p === '/api/hello') return json(route, { ok: true })
    if (p === '/api/feedback') { ctl.feedback.push(body); return json(route, { ok: true }) }
    if (p === '/api/conference/scan') { ctl.scans.push(body); return json(route, { ok: true }) }
    if (o.catalog && p.startsWith('/api/catalog')) {
      const c = o.catalog
      if (p === '/api/catalog') return json(route, c.list)
      if (p === '/api/catalog/resolve') { ctl.resolves.push(body.url); return json(route, c.resolve?.(body.url) ?? { kind: 'unknown' }) }
      if (p === '/api/catalog/request') { ctl.requests.push(body.url); return json(route, { ok: true }) }
      if (p === '/api/catalog/rank') { ctl.ranks.push(body); const picks = c.rank?.(body); return picks ? json(route, { picks }) : json(route, { detail: 'down' }, 500) }
      const d = c.details[decodeURIComponent(p.slice('/api/catalog/'.length))]
      return d ? json(route, d) : json(route, { detail: 'unknown conference' }, 404)
    }
    if (p === '/api/conference/status') return o.conference ? json(route, conference.status) : json(route, {}, 404)
    if (p === '/api/conference/concepts') return json(route, conference.pool)
    if (p === '/api/conference/candidates') return json(route, conference.candidates)
    if (p === '/api/pairs/find') return !o.compare ? json(route, {}, 404) : body.video_id ? json(route, compare.pairs) : json(route, { detail: 'missing' }, 422)
    if (p === '/api/pairs/known') return json(route, { pairs: [] })
    if (p === '/api/compare') return json(route, compare.result)
    if (p === '/api/sessions') return json(route, { sessions: [{ video_id: graph.video.video_id, title: graph.video.title, source: 'live', concepts: graph.concepts.length, preparsed: true }] })
    if (p.startsWith('/api/graph/')) return json(route, graph)
    if (p === '/api/narrate') { ctl.narrated.push(body.text); return json(route, { audio_url: null, text: body.text, lang: body.lang }) }
    if (p === '/api/translate') return json(route, { text: body.text, sig: 'sig-t' })
    if (p === '/api/profile/suggest') return json(route, { suggestions: [] })
    if (p === '/api/analogies') {
      if (o.analogyMs) await new Promise(r => setTimeout(r, o.analogyMs))
      return json(route, { analogies: body.concept_ids.map((id: string) => ({ concept_id: id, anchor_concept_id: null, anchor_label: 'Kafka', text: LONG_ANALOGY })) })
    }
    if (p === '/api/proactive/tick') {
      ctl.ticks.push({ t: body.t, simulate: body.simulate, trigger: body.trigger })
      if (body.trigger) return json(route, { event: TRIGGER_EVENTS[body.trigger] ?? null })
      if (body.simulate) {
        const all = Object.values(TRIGGER_EVENTS).sort((a, b) => a.at_s - b.at_s)
        return json(route, { event: all.find(e => e.at_s > body.t + 0.5) ?? all[0] })
      }
      return json(route, { event: ctl.playback.shift() ?? null })
    }
    return json(route, { detail: 'not mocked' }, 404)
  })
  return ctl
}

/** Open the app and load the test talk in Single video. */
export async function openTalk(page: Page, o: { readyDelay?: number } = {}) {
  await page.goto('/')
  if (o.readyDelay) await page.evaluate(ms => { (window as any).__readyDelay = ms }, o.readyDelay)
  await page.getByLabel('Talk').selectOption(graph.video.video_id)
  await expect(page.getByRole('button', { name: /Full map/ }).first()).toBeVisible()
  await page.waitForFunction(() => !!(window as any).__player)
}
export const setTime = (page: Page, t: number) => page.evaluate(t => { (window as any).__player.t = t }, t)
export const play = (page: Page) => page.evaluate(() => (window as any).__player.playVideo())
/** End the utterance being spoken (waits until one is actually playing: the narrate round trip comes first). */
export const finishSpeech = async (page: Page) => {
  await page.waitForFunction(() => (window as any).__speech.busy)
  await page.evaluate(() => (window as any).__speech.finish())
}
export const speechBusy = (page: Page) => page.evaluate(() => (window as any).__speech.busy as boolean)
export const seeks = (page: Page) => page.evaluate(() => (window as any).__player.seeks as number[])
export const slot = (page: Page) => page.getByRole('region', { name: 'Copilot alert' })
export const history = (page: Page) => page.getByRole('region', { name: 'Earlier alerts' })

/** Configure the fake players per video id; call before the page loads. */
export const ytConfig = (page: Page, cfg: { delay?: Record<string, number>; never?: string[]; refuseFirst?: string[]; stall?: Record<string, number>; advance?: boolean; watch?: Record<string, number> }) =>
  page.addInitScript(c => { const w = window as any; w.__ytCfg = { ...(w.__ytCfg ?? {}), ...c }; if (c.watch) w.__ytWatch = c.watch }, cfg)
export const fake = (page: Page, vid: string) => page.evaluate(v => { const p = (window as any).__players[v]; return p ? { seeks: p.seeks as number[], plays: p.plays as number, dropped: p.dropped as number, state: p.state as number } : null }, vid)
export const playerState = (page: Page, label: string) => page.locator(`[data-player-state]:has(> div[title^="${label}"])`)
