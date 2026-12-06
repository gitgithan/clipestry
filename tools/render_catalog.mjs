// Render a public page in headless Chromium and report the JSON responses the page itself loads (what every visitor's browser fetches).
// Usage: node tools/render_catalog.mjs <url> [--out DIR] [--wait MS] [--scrolls N] [--more-secs S] [--timeout MS]
// Also presses a visible "Show more" / "Load more" button (what a visitor does) until the button is gone or no data comes back (--more-secs S sets an optional time limit), so paged catalogs load fully.
// Prints one JSON object on stdout: {url, final_url, title, responses:[{url, method, status, bytes, file, sample}], links:[{href,text}], error}
// With --out, each captured body is saved there in full (the Python side maps them to talk records); nothing else is written.
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'fs'
const a = process.argv.slice(2)
const url = a[0]
const opt = (k, d) => { const i = a.indexOf(k); return i > 0 ? a[i + 1] : d }
const out = opt('--out', ''), wait = +opt('--wait', 6000), scrolls = +opt('--scrolls', 6), moreSecs = +opt('--more-secs', 0)  // 0 = no time limit
const res = { url, final_url: null, title: null, responses: [], links: [], error: null }
const hardMs = +opt('--timeout', moreSecs ? (moreSecs + 60) * 1000 : 0)
const hard = hardMs ? setTimeout(() => { res.error = 'hard timeout'; console.log(JSON.stringify(res)); process.exit(0) }, hardMs) : null
let b
try {
  if (!/^https?:\/\//.test(url || '')) throw new Error('need an http(s) url')
  if (out) mkdirSync(out, { recursive: true })
  b = await chromium.launch({ channel: 'chromium' })
  const ctx = await b.newContext({ viewport: { width: 1400, height: 1000 }, userAgent: 'Mozilla/5.0 (compatible; ClipestryBot/0.1)' })
  const p = await ctx.newPage()
  // never let the page (or a redirect) reach loopback / private addresses by name; hostnames that resolve privately are the caller's guard.safe_public_url job
  const privHost = h => /^(localhost|.*\.localhost|.*\.internal|metadata\.google\.internal)$/i.test(h) || /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[?::1\]?$)/.test(h)
  // images, fonts and media are not needed to read a catalog and make every 'Show more' press slower as the page grows
  await p.route('**/*', r => { try { const t = r.request().resourceType(); return privHost(new URL(r.request().url()).hostname) || t === 'image' || t === 'font' || t === 'media' ? r.abort() : r.continue() } catch { return r.abort() } })
  const pending = []
  p.on('response', r => pending.push((async () => {
    try {
      const rt = r.request().resourceType()
      if (rt !== 'xhr' && rt !== 'fetch') return
      const ct = r.headers()['content-type'] || ''
      const body = await r.text()
      if (!/json/.test(ct) && !/^\s*[\[{]/.test(body)) return
      let j; try { j = JSON.parse(body) } catch { return }
      const i = res.responses.length
      const file = out ? `${out}/r${i}.json` : null
      if (file) writeFileSync(file, body)
      res.responses.push({ url: r.url(), method: r.request().method(), status: r.status(), bytes: body.length, file, sample: body.slice(0, 400) })
    } catch {}
  })()))
  await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 })
  await p.waitForTimeout(wait)
  for (let i = 0; i < scrolls; i++) { await p.mouse.wheel(0, 4000); await p.waitForTimeout(700) }
  const more = p.getByRole('button', { name: /^(show|load|view)\s+more/i }).first()
  const t0 = Date.now(); res.more_clicks = 0
  res.stop_reason = 'time budget used'
  while (!moreSecs || Date.now() - t0 < moreSecs * 1000) {
    let seen = false
    for (let k = 0; k < 6 && !seen; k++) {                    // the button can be absent for a moment while the last page loads
      seen = await more.isVisible().catch(() => false)
      if (!seen) { await p.mouse.wheel(0, 3000); await p.waitForTimeout(1000) }
    }
    if (!seen) { res.stop_reason = 'no Show more button left'; break }
    const next = p.waitForResponse(r => ['xhr', 'fetch'].includes(r.request().resourceType()), { timeout: 20000 }).catch(() => null)
    await more.click({ timeout: 3000 }).catch(() => {}); res.more_clicks++
    if (!(await next)) { res.stop_reason = 'no data came back after a press'; break }
    await p.waitForTimeout(150)
  }
  await Promise.allSettled(pending)
  res.final_url = p.url(); res.title = await p.title()
  res.links = await p.$$eval('a[href]', as => as.slice(0, 3000).map(x => ({ href: x.href, text: (x.innerText || '').trim().slice(0, 140) })))
} catch (e) { res.error = String(e.message || e).slice(0, 300) }
finally { if (hard) clearTimeout(hard); try { await b?.close() } catch {} }
res.responses.sort((x, y) => y.bytes - x.bytes)
console.log(JSON.stringify(res))
