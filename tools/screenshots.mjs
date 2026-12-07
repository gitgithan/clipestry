// README screenshots. Uses only already-parsed talks (never Parse, never Scan) and stubs playback ticks.
// Run: cd tools && npm i && npx playwright install chromium && CLIPESTRY_URL=http://localhost:8080/ node screenshots.mjs  (needs ffmpeg)
import { execFileSync } from 'child_process'
import { chromium } from 'playwright'
const OUT = new URL('../docs/screenshots', import.meta.url).pathname
const BASE = process.env.CLIPESTRY_URL || 'http://localhost:8080/'
const ABOUT = "I'm a backend engineer running Kubernetes and Kafka for a fintech. I want to learn how AWS is building AI chips and data centers, and how agents are secured."
const b = await chromium.launch({ channel: 'chromium', headless: !process.env.HEADED, args: ['--autoplay-policy=no-user-gesture-required'] })   // HEADED=1 for a real window: headless cannot start YouTube playback
const mk = async (w, h) => { const c = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 }); const p = await c.newPage()   // 2x for sharp shots
  let last = 0
  await p.route('**/api/proactive/tick', async r => {
    const q = JSON.parse(r.request().postData() || '{}'); if (!q.simulate && !q.trigger) return r.fulfill({ status: 200, contentType: 'application/json', body: '{"event":null}' })
    if (q.simulate) q.t = last
    const res = await r.fetch({ postData: JSON.stringify(q) })
    try { const j = await res.json(); if (j.event && typeof j.event.at_s === 'number') last = j.event.at_s } catch {}
    await r.fulfill({ response: res }) })
  p.setDefaultTimeout(60000); p.on('crash', () => console.log('page crashed'));
  await p.goto(BASE, { waitUntil: 'domcontentloaded' }); return p }

// Conference picker: AWS lane, parsed talks only, one ticked. Nothing is parsed (no Parse, no Scan).
const c0 = await mk(1440, 1000)
await c0.waitForSelector('textarea', { timeout: 60000 })
await c0.locator('textarea').fill(ABOUT)
await c0.getByRole('button', { name: 'Find talks for me' }).click()
// Ranking takes about 30 s and the button reads "Thinking…" until it finishes; wait for it to come back before filtering
await c0.getByRole('button', { name: /Thinking/ }).waitFor({ state: 'visible', timeout: 10000 }).catch(() => {})
await c0.getByRole('button', { name: 'Find talks for me' }).waitFor({ timeout: 150000 })
await c0.waitForTimeout(2000)
await c0.getByRole('button', { name: /AWS re:Invent 2026/ }).first().click()
await c0.waitForTimeout(1500)
const parsedOnly = c0.getByLabel('Already parsed', { exact: true })
await parsedOnly.check()
await c0.getByLabel('Not parsed', { exact: true }).uncheck().catch(() => {})
if (!(await parsedOnly.isChecked())) throw new Error('Already parsed filter did not stay on')
await c0.waitForTimeout(1000)
// Ctrl+click picks a talk (plain click opens it), so the tray counts one parsed talk
await c0.locator('div:visible', { hasText: /^AWS re:Invent 2026 - Technical Innovations Keynote/ }).last().click({ modifiers: ['Control'], timeout: 8000 }).catch(() => console.log('no visible parsed card to tick; shot keeps the Already parsed filter'))
await c0.waitForTimeout(1200)
await c0.screenshot({ path: `${OUT}/conference.png`, fullPage: true })
await c0.close()

// Single video at laptop size, marks from "Suggest marks" in Your topics
const p = await mk(1440, 900)
await p.waitForSelector('textarea', { timeout: 60000 })
await p.evaluate(([m, a]) => { localStorage.setItem('clipestry-marks', JSON.stringify(m)); localStorage.setItem('clipestry-about', a) }, [{ 'AWS Trainium3SR': 'known', 'AWS Trainium4': 'want', 'Reinforcement Learning & AWS Neuron Explorer': 'want' }, ABOUT])
await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForSelector('textarea', { timeout: 60000 })
await p.getByRole('button', { name: /Single video/ }).click(); await p.waitForSelector('select')
await p.locator('select').first().selectOption('0wajYQ2eZGA'); await p.waitForSelector('text=Now discussing', { timeout: 60000 }); await p.waitForTimeout(2000)
await p.getByRole('button', { name: /Your topics/ }).click().catch(() => {})
await p.waitForTimeout(1500)
if ((await p.getByRole('button', { name: /Your topics/ }).getAttribute('aria-expanded')) !== 'true') await p.getByRole('button', { name: /Your topics/ }).click()
await p.waitForTimeout(800)
await p.getByRole('button', { name: /Suggest marks/ }).click().catch(() => console.log('no Suggest marks button'))
await p.waitForTimeout(15000)
if ((await p.getByRole('button', { name: /Your topics/ }).getAttribute('aria-expanded')) !== 'true') await p.getByRole('button', { name: /Your topics/ }).click()
await p.waitForTimeout(800)
{ await p.waitForTimeout(1500); const bb = await p.locator('section.panel:visible', { hasText: 'Your topics' }).first().boundingBox(); await p.screenshot({ path: `${OUT}/your-topics.png`, clip: { x: 0, y: 56, width: 1440, height: Math.min(844, bb.y + bb.height + 12 - 56) } }) }
await p.getByRole('button', { name: /Your topics/ }).click(); await p.waitForTimeout(400)
console.log('next triggers')
for (let i = 0; i < 3; i++) { await p.getByRole('button', { name: /Next trigger/ }).click(); await p.waitForTimeout(3000) }
console.log('wait video')
const lum = async () => { const f = `${OUT}/../_p.png`; const bb = await p.locator('iframe').first().boundingBox(); await p.screenshot({ path: f, clip: bb, timeout: 15000 }); return execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-vf', 'crop=iw*0.8:ih*0.6:iw*0.1:ih*0.1,scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']).readUInt8(0) }
// Never await play(): its promise never settles when the player is stuck. Cap every frame call.
const nudge = async () => { const yf = p.frames().find(f => /youtube/.test(f.url())); if (yf) await Promise.race([yf.evaluate(() => { document.querySelector('video')?.play().catch(() => {}) }).catch(() => {}), new Promise(r => setTimeout(r, 5000))]) }
for (let k = 0, v; k < 16 && (v = await lum()) < 35; k++) { console.log('  lum', v); await p.waitForTimeout(2500); if (k % 4 === 3) await nudge() }
console.log('video lum', await lum())
await p.getByRole('button', { name: /Explain this in terms/ }).click().catch(() => {}); await p.waitForTimeout(6000)
await p.mouse.move(700, 880); await p.waitForTimeout(400)
await p.screenshot({ path: `${OUT}/single-video.png`, fullPage: true }); console.log('single-video')
await p.keyboard.press('m'); await p.waitForTimeout(2500)
await p.screenshot({ path: `${OUT}/map-mode.png` })
await p.keyboard.press('Escape'); await p.waitForTimeout(800)
await p.getByRole('tab', { name: /Sources/ }).evaluate(e => e.scrollIntoView({ block: 'start' })).catch(() => {}); await p.waitForTimeout(600)
await p.screenshot({ path: `${OUT}/sources.png`, fullPage: true })
await p.getByRole('button', { name: '⇄ Compare', exact: true }).click(); await p.waitForTimeout(800)
const sels = p.locator('select[aria-label="Second idea"]')
const opts = await sels.locator('option').allInnerTexts(); const target = opts.find(o => /Capacity Drops|Robotic Server|Parallelized/.test(o)) ?? opts[1]
await sels.selectOption({ label: target })
await p.getByRole('button', { name: 'Compare', exact: true }).click()
await p.waitForSelector('text=Shared foundation', { timeout: 90000 }).catch(() => console.log('no diff result')); await p.waitForTimeout(1200)
await p.getByRole('tab', { name: /Compare two/ }).evaluate(e => e.scrollIntoView({ block: 'start' })).catch(() => {}); await p.waitForTimeout(500)
await p.screenshot({ path: `${OUT}/compare-ideas.png`, fullPage: true })
await b.close()
