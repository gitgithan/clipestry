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
  await p.goto(BASE, { waitUntil: 'domcontentloaded' }); return p }

if (process.env.ONLY !== 'lang') {   // ONLY=lang retakes just the Lang Compare shots
// Conference, tall so all four steps show
const c0 = await mk(1440, 2000)
await c0.waitForSelector('textarea', { timeout: 60000 })
await c0.locator('textarea').fill(ABOUT)
await c0.getByRole('button', { name: 'Find talks for me' }).click()
await c0.waitForSelector('text=★ for you', { timeout: 60000 })
await c0.waitForSelector('button:has-text("Find talks for me"):not([disabled])'); await c0.waitForTimeout(2500)
let safe = false
for (let k = 0; k < 5 && !safe; k++) { await c0.getByRole('button', { name: 'Already parsed (free)' }).click(); await c0.waitForTimeout(800); safe = /0 new to parse/.test(await c0.locator('body').innerText()) }
if (!safe) throw new Error('would parse new talks')
await c0.getByRole('button', { name: /^Scan \d+ selected/ }).click()
await c0.waitForSelector('text=/Marked \\d+ topic/', { timeout: 90000 })
// a couple of hand marks so ✓ shows too
for (const t of ['Agentic AI', 'Amazon Bedrock']) { const chip = c0.locator('span.inline-flex', { hasText: t }).first(); await chip.getByRole('button', { name: 'I know this' }).click().catch(() => {}); await c0.waitForTimeout(250) }
await c0.waitForTimeout(1500)
await c0.screenshot({ path: `${OUT}/conference.png` })
const marks = await c0.evaluate(() => localStorage.getItem('clipestry-marks'))
const why = await c0.evaluate(() => localStorage.getItem('clipestry-why'))
await c0.close()

// Single video at laptop size, same profile
const p = await mk(1440, 900)
await p.evaluate(([m, w, a]) => { localStorage.setItem('clipestry-marks', m); localStorage.setItem('clipestry-why', w); localStorage.setItem('clipestry-about', a); localStorage.setItem('howto-hidden', '1') }, [marks, why, ABOUT])
await p.reload({ waitUntil: 'domcontentloaded' })
await p.getByRole('button', { name: /Single video/ }).click(); await p.waitForSelector('select')
await p.locator('select').first().selectOption('0wajYQ2eZGA'); await p.waitForSelector('text=Now discussing', { timeout: 60000 }); await p.waitForTimeout(2000)
// "Your topics" panel open
await p.getByRole('button', { name: /Your topics/ }).click(); await p.waitForTimeout(800)
{ await p.waitForTimeout(1500); const bb = await p.locator('section.panel:visible', { hasText: 'Your topics' }).first().boundingBox(); await p.screenshot({ path: `${OUT}/your-topics.png`, clip: { x: 0, y: 56, width: 1440, height: Math.min(844, bb.y + bb.height + 12 - 56) } }) }
await p.getByRole('button', { name: /Your topics/ }).click(); await p.waitForTimeout(400)
for (let i = 0; i < 3; i++) { await p.getByRole('button', { name: /Next trigger/ }).click(); await p.waitForTimeout(3000) }
const lum = async () => { const f = `${OUT}/../_p.png`; await p.locator('iframe').first().screenshot({ path: f }); return execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-vf', 'crop=iw*0.8:ih*0.6:iw*0.1:ih*0.1,scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']).readUInt8(0) }
for (let k = 0; k < 8 && (await lum()) < 35; k++) await p.waitForTimeout(2500)
await p.getByRole('button', { name: /Explain this in terms/ }).click().catch(() => {}); await p.waitForTimeout(6000)
await p.mouse.move(700, 880); await p.waitForTimeout(400)
await p.screenshot({ path: `${OUT}/single-video.png` })
await p.keyboard.press('m'); await p.waitForTimeout(2500)
await p.locator('button.react-flow__controls-fitview').first().click().catch(() => {}); await p.waitForTimeout(1200)
await p.screenshot({ path: `${OUT}/map-mode.png` })
await p.keyboard.press('Escape'); await p.waitForTimeout(800)
await p.getByRole('tab', { name: /Sources/ }).evaluate(e => e.scrollIntoView({ block: 'start' })); await p.waitForTimeout(600)
await p.screenshot({ path: `${OUT}/sources.png` })
await p.getByRole('button', { name: /Compare with another idea/ }).click(); await p.waitForTimeout(800)
const sels = p.locator('select[aria-label="Second idea"]')
const opts = await sels.locator('option').allInnerTexts(); const target = opts.find(o => /Capacity Drops|Robotic Server|Parallelized/.test(o)) ?? opts[1]
await sels.selectOption({ label: target })
await p.getByRole('button', { name: 'Compare', exact: true }).click()
await p.waitForSelector('text=Shared foundation', { timeout: 90000 }).catch(() => console.log('no diff result')); await p.waitForTimeout(1200)
await p.getByRole('tab', { name: /Compare two/ }).evaluate(e => e.scrollIntoView({ block: 'start' })); await p.waitForTimeout(500)
await p.screenshot({ path: `${OUT}/compare-ideas.png` })

}

// Lang Compare (pairs and comparison are cached for the CEO keynote)
const q = await mk(1600, 1300)
await q.locator('nav button', { hasText: 'Lang Compare' }).click(); await q.waitForTimeout(800)
await q.getByRole('button', { name: '中文', exact: true }).click(); await q.getByRole('button', { name: /Find .* versions/ }).click()
await q.getByRole('button', { name: /Compare with the English talk/ }).first().waitFor({ timeout: 90000 })
await q.getByRole('button', { name: /Compare with the English talk/ }).first().click()
await q.waitForSelector('text=Slide density', { timeout: 150000 }); await q.waitForTimeout(4000)
// simultaneous seek: click a shared idea, both videos jump to where each talk covers it.
// Start each player on its own first: two YouTube players starting at once in automated Chromium can leave one stuck.
const yt = () => q.frames().filter(f => /youtube/.test(f.url()))
const vstate = () => Promise.all(yt().map(f => f.evaluate(() => { const v = document.querySelector('video'); return v ? [v.readyState, v.currentTime] : [0, 0] }).catch(() => [0, 0])))
for (const id of ['b:c1', 'a:c1']) { await q.locator(`.react-flow__node[data-id="${id}"]`).click(); for (let k = 0; k < 12; k++) { await q.waitForTimeout(1000); if ((await vstate()).filter(v => v[0] >= 3).length >= (id === 'b:c1' ? 1 : 2)) break } }
for (const f of yt()) await f.evaluate(() => document.querySelector('video')?.pause()).catch(() => {})
await q.locator('.react-flow__node[data-id="a:c8"]').click()
for (let k = 0; k < 20; k++) { await q.waitForTimeout(1000); const v = await vstate(); if (v.length === 2 && v.every(x => x[0] >= 3 && x[1] > 60)) break }
await q.waitForTimeout(2500)
console.log('seek', JSON.stringify(await vstate()))
await q.locator('.react-flow__node[data-id="a:c8"]').hover()
await q.evaluate(() => document.querySelector('.overflow-y-auto')?.scrollTo(0, 0)); await q.waitForTimeout(500)
await q.screenshot({ path: `${OUT}/lang-seek.png` })
// case studies and framing differences
await q.setViewportSize({ width: 1600, height: 900 }); await q.locator('section', { hasText: 'Case studies' }).last().evaluate(e => e.scrollIntoView({ block: 'start' })); await q.waitForTimeout(800)
await q.screenshot({ path: `${OUT}/lang-details.png` })
console.log('done'); await b.close()
