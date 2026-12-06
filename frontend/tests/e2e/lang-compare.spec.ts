import { expect, test, type Page } from '@playwright/test'
import { fake, playerState, setup, ytConfig } from './mocks'

const EN = 'vidAAAAAAA1', ZH = 'vidZHZHZHZ1'
const seeksOf = async (page: Page, vid: string) => (await fake(page, vid))?.seeks ?? []

async function openCompare(page: Page, beforeOpen?: () => Promise<void>, players = 2) {
  await setup(page, { compare: true })
  await page.addInitScript(() => { const w = window as any; w.__ytCfg = { advance: true, ...(w.__ytCfg ?? {}) } })
  await beforeOpen?.()
  await page.goto('/')
  await page.getByRole('button', { name: /Lang Compare/ }).click()
  await page.getByRole('button', { name: 'Find 中文 versions' }).click()
  await page.getByRole('button', { name: /Compare with the English talk/ }).click()
  await expect(page.getByRole('heading', { name: /ideas in both/ })).toBeVisible()
  await expect.poll(() => page.evaluate(() => Object.keys((window as any).__players).length)).toBe(players)
}

test('two threads in talk order, curved lines with similarity, gloss, language named 中文', async ({ page }) => {
  await openCompare(page)
  await expect(page.getByRole('heading', { name: /ideas in both/ })).toHaveText('4 ideas in both, 8 only in English, 8 only in 中文')
  await expect(page.getByText('中文 · IN TALK ORDER')).toBeVisible()
  const ys = async (side: string, ids: string[]) => Promise.all(ids.map(async id => (await page.locator(`[data-id="${side}:${id}"]`).boundingBox())!.y))
  const a = await ys('a', ['a1', 'a2', 'a3', 'a4'])
  expect([...a].sort((x, y) => x - y)).toEqual(a)
  const b = await ys('b', ['b1', 'b2', 'b3', 'b4'])
  expect([...b].sort((x, y) => x - y)).toEqual(b)
  for (const s of ['0.91', '0.87', '0.74', '0.66']) await expect(page.locator('svg text', { hasText: s })).toHaveCount(1)
  await expect(page.locator('[data-id="b:b4"]')).toContainText('Local customer story')
})

test('a shared idea seeks both players to their own times; a one-language idea only its own; players stay in view', async ({ page }) => {
  await openCompare(page)
  await page.locator('[data-id="a:a2"]').click()
  await expect.poll(() => seeksOf(page, 'vidAAAAAAA1')).toEqual([150])
  await expect.poll(() => seeksOf(page, 'vidZHZHZHZ1')).toEqual([300])
  await page.locator('[data-id="b:b4"]').click()
  await expect.poll(() => seeksOf(page, 'vidZHZHZHZ1')).toEqual([300, 700])
  expect(await seeksOf(page, 'vidAAAAAAA1')).toEqual([150])
  await page.locator('[data-id="a:a4"]').click()
  await expect.poll(() => seeksOf(page, 'vidAAAAAAA1')).toEqual([150, 380])
  expect(await seeksOf(page, 'vidZHZHZHZ1')).toEqual([300, 700])
  // the last idea is far down the page: after clicking it, both players are still on screen
  const last = page.locator('[data-id="b:b12"]')
  await last.scrollIntoViewIfNeeded()
  await last.click()
  await expect.poll(() => seeksOf(page, 'vidAAAAAAA1')).toEqual([150, 380, 590])
  for (const f of await page.locator('[data-player-state]').all()) {
    const box = (await f.boundingBox())!
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height).toBeLessThanOrEqual(900)
  }
})

test('candidates show a confidence bar with reasons on hover; shared case studies are green with ━, no SHARED word', async ({ page }) => {
  await setup(page, { compare: true })
  await page.goto('/')
  await page.getByRole('button', { name: /Lang Compare/ }).click()
  await page.getByRole('button', { name: 'Find 中文 versions' }).click()
  const meter = page.getByRole('meter', { name: 'How likely the same event' })
  await expect(meter).toHaveAttribute('aria-valuenow', '90')
  await expect(meter).toHaveAttribute('title', '90% likely the same event\n• Same keynote, Chinese stage')
  await expect(page.getByText('Same keynote, Chinese stage')).toHaveCount(0)
  await page.getByRole('button', { name: /Compare with the English talk/ }).click()
  await expect(page.getByRole('heading', { name: /ideas in both/ })).toBeVisible()
  await expect(page.getByText('SHARED', { exact: true })).toHaveCount(0)
  const acme = page.getByTitle('In both talks')
  await expect(acme).toHaveCount(2)
  await expect(acme.first()).toHaveCSS('color', 'rgb(76, 199, 119)')
  await expect(acme.first()).toContainText('━ Acme')
})

test('a seek sent before the player is ready is held and delivered after ready', async ({ page }) => {
  await ytConfig(page, { delay: { [EN]: 1500 } })
  await openCompare(page)
  await page.locator('[data-id="a:a2"]').click()
  await expect(playerState(page, 'EN')).toHaveAttribute('data-player-state', 'loading')
  expect(await seeksOf(page, EN)).toEqual([])
  await expect.poll(() => seeksOf(page, EN)).toEqual([150])
  expect((await fake(page, EN))!.dropped).toBe(0)
  await expect(playerState(page, 'EN')).toHaveAttribute('data-player-state', 'playing')
})

test('the latest seek wins when several are sent before ready', async ({ page }) => {
  await ytConfig(page, { delay: { [EN]: 1500 } })
  await openCompare(page)
  await page.locator('[data-id="a:a2"]').click()
  await page.locator('[data-id="a:a4"]').click()
  await expect.poll(() => seeksOf(page, EN)).toEqual([380])
})

test('a player that ignores the first seek+play is driven again and ends playing', async ({ page }) => {
  await ytConfig(page, { refuseFirst: [ZH] })
  await openCompare(page)
  await page.locator('[data-id="a:a2"]').click()
  await expect(playerState(page, 'EN')).toHaveAttribute('data-player-state', 'playing')
  await expect(playerState(page, '中文')).not.toHaveAttribute('data-player-state', 'playing', { timeout: 1500 })
  await expect(playerState(page, '中文')).toHaveAttribute('data-player-state', 'playing', { timeout: 7000 })
  const z = (await fake(page, ZH))!
  expect(z.plays).toBe(2); expect(z.seeks).toEqual([300, 300])
})

test('a shared idea seeks both players and both reach playing, with the time shown', async ({ page }) => {
  await openCompare(page)
  await page.locator('[data-id="a:a2"]').click()
  await expect(playerState(page, 'EN')).toHaveAttribute('data-player-state', 'playing')
  await expect(playerState(page, '中文')).toHaveAttribute('data-player-state', 'playing')
  await expect(playerState(page, 'EN')).toHaveAttribute('data-player-time', /^1(5\d|60)$/)
  await expect(playerState(page, '中文')).toHaveAttribute('data-player-time', /^30\d$/)
})

test('when one player never loads, the page stays usable and clicking an idea still seeks the player that is ready', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  await ytConfig(page, { never: [ZH] })
  await openCompare(page)
  await expect(playerState(page, '中文')).toHaveAttribute('data-player-state', 'loading')
  // a shared idea: the English player seeks, the dead one is skipped without an error
  await page.locator('[data-id="a:a2"]').click()
  await expect.poll(() => seeksOf(page, EN)).toEqual([150])
  await expect(playerState(page, 'EN')).toHaveAttribute('data-player-state', 'playing')
  // an idea in the dead player's language does nothing harmful
  await page.locator('[data-id="b:b4"]').click()
  expect(await seeksOf(page, EN)).toEqual([150])
  // the page still responds: another idea, the case studies and the controls
  await page.locator('[data-id="a:a4"]').click()
  await expect.poll(() => seeksOf(page, EN)).toEqual([150, 380])
  await expect(page.getByRole('button', { name: 'Narrate takeaways' })).toBeEnabled()
  await page.getByRole('button', { name: 'Find 中文 versions' }).click()
  await expect(page.getByRole('button', { name: /Compare with the English talk/ })).toBeVisible()
  expect(errors).toEqual([])
})

// The watchdog bounds are shortened for the tests (poll 100 ms, not playing in 400 ms, frozen clock 500 ms); the logic is the same.
const FAST = { pollMs: 100, verifyMs: 400, stallMs: 500 }
test('a player stalled in buffering recovers on the 1st re-drive', async ({ page }) => {
  await ytConfig(page, { stall: { [ZH]: 1 }, watch: FAST })
  await openCompare(page)
  await page.locator('[data-id="a:a2"]').click()
  await expect(playerState(page, '中文')).toHaveAttribute('data-player-state', 'buffering')
  await expect(playerState(page, '中文')).toHaveAttribute('data-player-state', 'playing', { timeout: 4000 })
  const z = (await fake(page, ZH))!
  expect(z.plays).toBe(2); expect(z.seeks).toEqual([300, 300])
})

test('a player stalled twice recovers on the 2nd re-drive, which is nudged by 0.5 s', async ({ page }) => {
  await ytConfig(page, { stall: { [ZH]: 2 }, watch: FAST })
  await openCompare(page)
  await page.locator('[data-id="a:a2"]').click()
  await expect(playerState(page, '中文')).toHaveAttribute('data-player-state', 'playing', { timeout: 5000 })
  const z = (await fake(page, ZH))!
  expect(z.plays).toBe(3); expect(z.seeks).toEqual([300, 300, 300.5])
})

test('a player that stalls through 3 re-drives is marked stalled; the page and the other player keep working', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  await ytConfig(page, { stall: { [ZH]: 99 }, watch: FAST })
  await openCompare(page)
  await page.locator('[data-id="a:a2"]').click()
  await expect(playerState(page, '中文')).toHaveAttribute('data-player-state', 'stalled', { timeout: 6000 })
  const z = (await fake(page, ZH))!
  expect(z.plays).toBe(4); expect(z.seeks).toEqual([300, 300, 300.5, 300.5])  // the original plus 3 re-drives, then it stops
  await page.waitForTimeout(1200)
  expect((await fake(page, ZH))!.plays).toBe(4)
  await expect(playerState(page, 'EN')).toHaveAttribute('data-player-state', 'playing')
  await page.locator('[data-id="a:a4"]').click()
  await expect.poll(() => seeksOf(page, EN)).toEqual([150, 380])
  await expect(page.getByRole('button', { name: 'Narrate takeaways' })).toBeEnabled()
  expect(errors).toEqual([])
})
