// Usage: BASE_URL=http://localhost:8080 node tools/screenshots.mjs [--slice p0|p1|p2|p3]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE_URL = process.env.BASE_URL || 'http://localhost:8080';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'screenshots');
const si = process.argv.indexOf('--slice');
const slice = si > -1 ? process.argv[si + 1] : 'all';
const want = (s) => slice === 'all' || slice === s;
mkdirSync(OUT, { recursive: true });

const warn = (m) => console.warn(`WARN: ${m}`);
const settle = (page, ms = 1200) => page.waitForTimeout(ms);

// Find first visible match among candidates; returns locator or null.
async function find(page, label, ...cands) {
  for (const c of cands) {
    const l = c.first();
    try { await l.waitFor({ state: 'visible', timeout: 4000 }); return l; } catch {}
  }
  warn(`missing selector: ${label}`);
  return null;
}
const btn = (page, re) => [page.getByRole('button', { name: re }), page.getByText(re)];
async function click(page, label, re) {
  const l = await find(page, label, ...btn(page, re));
  if (!l) return false;
  try { await l.click({ timeout: 5000 }); await settle(page); return true; }
  catch (e) { warn(`click failed: ${label}: ${e.message.split('\n')[0]}`); return false; }
}
async function shot(page, name) {
  await page.screenshot({ path: join(OUT, name), fullPage: false });
  console.log(`saved ${name}`);
}

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.setDefaultTimeout(8000);

try {
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 20000 });
} catch (e) {
  console.error(`Cannot reach ${BASE_URL}: ${e.message.split('\n')[0]}`);
  await browser.close();
  process.exit(1);
}
await settle(page, 1500);

// P0 seed: discovery + chips
if (want('p0')) {
  await click(page, 'Discover', /discover/i);
  await settle(page, 4000);
  await shot(page, 'p0-seed.png');

  // Set a few chips (known / want)
  const chips = page.getByRole('button', { name: /^(known|want|neutral)\b|chip/i });
  const n = await chips.count().catch(() => 0);
  if (!n) warn('no knowledge chips found');
  for (let i = 0; i < Math.min(n, 3); i++) {
    try { await chips.nth(i).click({ timeout: 2000 }); if (i % 2) await chips.nth(i).click({ timeout: 2000 }); } catch {}
  }
  await settle(page, 800);
  // Click a graph node
  const node = await find(page, 'graph node',
    page.locator('[data-testid^="node"], .react-flow__node, .node, svg g.node, svg circle'));
  if (node) { try { await node.click({ timeout: 4000, force: true }); await settle(page, 1500); } catch (e) { warn('node click failed'); } }
  await shot(page, 'p0-main.png');
}

if (want('p1')) {
  if (await click(page, 'Simulate Next Trigger', /simulate next trigger/i)) {
    await settle(page, 1500);
    await shot(page, 'p1-alert.png');
  } else warn('skipping p1-alert.png');
  try {
    const g = await (await page.request.post(BASE_URL + '/api/discover', { data: {} })).json();
    const [a, b] = [g.concepts[0].label, g.concepts[Math.min(5, g.concepts.length - 1)].label];
    await page.getByPlaceholder('Concept A').fill(a);
    await page.getByPlaceholder('Concept B').fill(b);
  } catch (e) { warn('could not fill diff inputs: ' + e.message); }
  const diffBtn = await find(page, 'Diff', page.getByRole('button', { name: /^diff$/i }));
  if (diffBtn) {
    try { await diffBtn.click({ timeout: 4000 }); await settle(page, 3000); await shot(page, 'p1-diff.png'); }
    catch { warn('skipping p1-diff.png'); }
  } else warn('skipping p1-diff.png');
}

if (want('p2')) {
  const cp = await find(page, 'Copilot', ...btn(page, /copilot|ask|live|narrate|voice/i));
  if (cp) { try { await cp.click({ timeout: 4000 }); await settle(page, 2500); } catch {} }
  await shot(page, 'p2-copilot.png');
}

if (want('p3')) {
  const c = await find(page, 'Card', ...btn(page, /visual card|share card|card/i));
  if (c) {
    try { await c.click({ timeout: 4000 }); await settle(page, 3000); await shot(page, 'p3-card.png'); }
    catch { warn('skipping p3-card.png'); }
  } else warn('skipping p3-card.png');
}

if (want('p4')) {
if (await click(page, 'Lang Compare tab', /lang compare/i)) {
  await settle(page, 1000);
  if (await click(page, 'Find pairs', /find pairs/i)) { await settle(page, 12000); }
  await shot(page, 'p4-pairs.png');
  if (await click(page, 'Compare', /^compare$/i)) { await settle(page, 20000); await shot(page, 'p4-compare.png'); }
} else warn('skipping p4-pairs.png (tab hidden)');
}

await browser.close();
