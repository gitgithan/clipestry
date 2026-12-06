import { expect, test, type Page } from '@playwright/test'
import { setup } from './mocks'

const msgs = (page: Page, vid: string) => page.frame({ url: new RegExp(`/embed/${vid}`) })!.evaluate(() => (window as any).__msgs as { func: string; args: unknown[] }[])
const seeksOf = async (page: Page, vid: string) => (await msgs(page, vid)).filter(m => m.func === 'seekTo').map(m => m.args[0])

async function openCompare(page: Page) {
  await setup(page, { compare: true })
  await page.goto('/')
  await page.getByRole('button', { name: /Lang Compare/ }).click()
  await page.getByRole('button', { name: 'Find 中文 versions' }).click()
  await page.getByRole('button', { name: /Compare with the English talk/ }).click()
  await expect(page.getByRole('heading', { name: /ideas in both/ })).toBeVisible()
  await expect.poll(() => page.frames().filter(f => /\/embed\//.test(f.url())).length).toBe(2)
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
  for (const f of await page.locator('iframe').all()) {
    const box = (await f.boundingBox())!
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height).toBeLessThanOrEqual(900)
  }
})
