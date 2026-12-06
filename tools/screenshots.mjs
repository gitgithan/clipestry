// README screenshots. Uses only already-parsed talks (stops if Scan would parse anything new) and stubs playback ticks.
// Run: cd tools && npm i && npx playwright install chromium && CLIPESTRY_URL=http://localhost:8080/ node screenshots.mjs  (needs ffmpeg)
import { execFileSync } from 'child_process'
import { chromium } from 'playwright'
const OUT = new URL('../docs/screenshots', import.meta.url).pathname
const BASE = process.env.CLIPESTRY_URL || 'http://localhost:8080/'
const ABOUT = "I'm a backend engineer running Kubernetes and Kafka for a fintech. I want to learn how AWS is building AI chips and data centers, and how agents are secured."
const b = await chromium.launch({ channel: 'chromium', args: ['--autoplay-policy=no-user-gesture-required'] })
const mk = async (w, h) => { const c = await b.newContext({ viewport: { width: w, height: h } }); const p = await c.newPage()
  let last = 0
  await p.route('**/api/proactive/tick', async r => {
    const q = JSON.parse(r.request().postData() || '{}'); if (!q.simulate && !q.trigger) return r.fulfill({ status: 200, contentType: 'application/json', body: '{"event":null}' })
    if (q.simulate) q.t = last
    const res = await r.fetch({ postData: JSON.stringify(q) })
    try { const j = await res.json(); if (j.event && typeof j.event.at_s === 'number') last = j.event.at_s } catch {}
    await r.fulfill({ response: res }) })
  p.setDefaultTimeout(60000); p.on('crash', () => console.log('page crashed'));
  await p.routeWebSocket(/\/ws\/live/, ws => ws.close())   // no live voice in screenshots (audio playback is not needed and has crashed the page)
  await p.goto(BASE, { waitUntil: 'domcontentloaded' }); return p }

if (process.env.ONLY !== 'lang') {   // ONLY=lang retakes just the Lang Compare shots
// Conference, tall so all four steps show
const c0 = await mk(1440, 2000)
await c0.waitForSelector('textarea', { timeout: 60000 })
await c0.locator('textarea').fill(ABOUT)
await c0.getByRole('button', { name: 'Find talks for me' }).click()
await c0.waitForSelector('span:text-is("for you")', { timeout: 60000 })
await c0.waitForSelector('button:has-text("Find talks for me"):not([disabled])'); await c0.waitForTimeout(2500)
let safe = false
for (let k = 0; k < 5 && !safe; k++) { await c0.getByRole('button', { name: 'Already parsed (free)' }).click(); await c0.waitForTimeout(800); safe = /0 new to parse/.test(await c0.locator('body').innerText()) }
if (!safe) throw new Error('would parse new talks')
await c0.getByRole('button', { name: /^Scan \d+ selected/ }).click()
await c0.waitForSelector('text=/Marked \\d+ topic/', { timeout: 90000 })
// a couple of hand marks so ✓ shows too
for (const t of ['Agentic AI', 'Amazon Bedrock']) { const chip = c0.locator('span.inline-flex', { hasText: t }).first(); await chip.locator('button[title="I know this"]').click().catch(() => {}); await c0.waitForTimeout(250) }
await c0.waitForTimeout(1500)
await c0.screenshot({ path: `${OUT}/conference.png` })
const marks = await c0.evaluate(() => localStorage.getItem('clipestry-marks'))
const why = await c0.evaluate(() => localStorage.getItem('clipestry-why'))
await c0.close()

// Single video at laptop size, same profile
const p = await mk(1440, 900)
await p.waitForSelector('textarea', { timeout: 60000 })   // let the app load first, or its first save overwrites the seeded marks
await p.evaluate(([m, w, a]) => { localStorage.setItem('clipestry-marks', m); localStorage.setItem('clipestry-why', w); localStorage.setItem('clipestry-about', a); localStorage.setItem('howto-hidden', '1') }, [marks, why, ABOUT])
await p.reload({ waitUntil: 'domcontentloaded' })
await p.getByRole('button', { name: /Single video/ }).click(); await p.waitForSelector('select')
await p.locator('select').first().selectOption('0wajYQ2eZGA'); await p.waitForSelector('text=Now discussing', { timeout: 60000 }); await p.waitForTimeout(2000)
// "Your topics" panel open
if ((await p.getByRole('button', { name: /Your topics/ }).getAttribute('aria-expanded')) !== 'true') await p.getByRole('button', { name: /Your topics/ }).click()
await p.waitForTimeout(800)
{ await p.waitForTimeout(1500); const bb = await p.locator('section.panel:visible', { hasText: 'Your topics' }).first().boundingBox(); await p.screenshot({ path: `${OUT}/your-topics.png`, clip: { x: 0, y: 56, width: 1440, height: Math.min(844, bb.y + bb.height + 12 - 56) } }) }
await p.getByRole('button', { name: /Your topics/ }).click(); await p.waitForTimeout(400)
if (/0 ✓ 0 ★/.test(await p.getByRole('button', { name: /Your topics/ }).innerText())) throw new Error('marks did not carry over')
console.log('next triggers')
for (let i = 0; i < 3; i++) { await p.getByRole('button', { name: /Next trigger/ }).click(); await p.waitForTimeout(3000) }
console.log('wait video')
const lum = async () => { const f = `${OUT}/../_p.png`; const bb = await p.locator('iframe').first().boundingBox(); await p.screenshot({ path: f, clip: bb, timeout: 15000 }); return execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-vf', 'crop=iw*0.8:ih*0.6:iw*0.1:ih*0.1,scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']).readUInt8(0) }
// Never await play(): its promise never settles when the player is stuck, which hung whole runs. Cap every frame call.
const nudge = async () => { const yf = p.frames().find(f => /youtube/.test(f.url())); if (yf) await Promise.race([yf.evaluate(() => { document.querySelector('video')?.play().catch(() => {}) }).catch(() => {}), new Promise(r => setTimeout(r, 5000))]) }
for (let k = 0, v; k < 16 && (v = await lum()) < 35; k++) { console.log('  lum', v); await p.waitForTimeout(2500); if (k % 4 === 3) await nudge() }
console.log('video lum', await lum())
await p.getByRole('button', { name: /Explain this in terms/ }).click().catch(() => {}); await p.waitForTimeout(6000)
await p.mouse.move(700, 880); await p.waitForTimeout(400)
await p.screenshot({ path: `${OUT}/single-video.png` }); console.log('single-video')
await p.keyboard.press('m'); await p.waitForTimeout(2500)
// The default map view keeps text readable (zoom floor 0.8); don't press fit-view, which zooms out to show every node.
await p.screenshot({ path: `${OUT}/map-mode.png` })
await p.keyboard.press('Escape'); await p.waitForTimeout(800)
await p.getByRole('tab', { name: /Sources/ }).evaluate(e => e.scrollIntoView({ block: 'start' })); await p.waitForTimeout(600)
await p.screenshot({ path: `${OUT}/sources.png` })
await p.getByRole('button', { name: '⇄ Compare', exact: true }).click(); await p.waitForTimeout(800)
const sels = p.locator('select[aria-label="Second idea"]')
const opts = await sels.locator('option').allInnerTexts(); const target = opts.find(o => /Capacity Drops|Robotic Server|Parallelized/.test(o)) ?? opts[1]
await sels.selectOption({ label: target })
await p.getByRole('button', { name: 'Compare', exact: true }).click()
await p.waitForSelector('text=Shared foundation', { timeout: 90000 }).catch(() => console.log('no diff result')); await p.waitForTimeout(1200)
await p.getByRole('tab', { name: /Compare two/ }).evaluate(e => e.scrollIntoView({ block: 'start' })); await p.waitForTimeout(500)
await p.screenshot({ path: `${OUT}/compare-ideas.png` })

}

// Lang Compare (pairs and comparison are cached for the CEO keynote)
// Simultaneous seek: click a shared idea, both videos jump to where each talk covers it. In automated Chromium a
// YouTube player sometimes stays stuck at readyState 0 for good (random, not timing); then reload and try again.
let q = await mk(1600, 1300)
const yt = () => q.frames().filter(f => /youtube/.test(f.url()))
const vstate = () => Promise.all(yt().map(f => f.evaluate(() => { const v = document.querySelector('video'); return v ? [v.readyState, v.currentTime] : [0, 0] }).catch(() => [0, 0])))
let ok = false
for (let tryN = 1; tryN <= 5 && !ok; tryN++) {
  if (tryN > 1) { await q.context().close(); q = await mk(1600, 1300) }   // a reload in the same context kept failing
  await q.locator('nav button', { hasText: 'Lang Compare' }).click(); await q.waitForTimeout(800)
  await q.getByRole('button', { name: '中文', exact: true }).click(); await q.getByRole('button', { name: /Find .* versions/ }).click()
  await q.getByRole('button', { name: /Compare with the English talk/ }).first().click()
  await q.waitForSelector('text=Slide density', { timeout: 150000 }); await q.waitForTimeout(3000)
  await q.locator('[data-id="a:c8"]').click()
  for (let k = 0; k < 10 && !ok; k++) { await q.waitForTimeout(1000); const v = await vstate(); ok = v.length === 2 && v.every(x => x[0] >= 3 && x[1] > 60) }
  console.log('lang seek try', tryN, ok ? 'both jumped' : 'a player stuck', JSON.stringify(await vstate()))
}
if (!ok) throw new Error('a Lang Compare player never played')
await q.waitForTimeout(2500)
await q.locator('[data-id="a:c8"]').hover()
await q.evaluate(() => document.querySelector('.overflow-y-auto')?.scrollTo(0, 0)); await q.waitForTimeout(500)
await q.screenshot({ path: `${OUT}/lang-seek.png` })
// case studies and framing differences
await q.setViewportSize({ width: 1600, height: 900 }); await q.locator('section', { hasText: 'Case studies' }).last().evaluate(e => e.scrollIntoView({ block: 'start' })); await q.waitForTimeout(800)
await q.screenshot({ path: `${OUT}/lang-details.png` })
console.log('done'); await b.close()
