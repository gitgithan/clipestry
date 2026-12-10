import { expect, test } from '@playwright/test'
import { setup, type CatalogMock } from './mocks'
import aws from '../fixtures/catalog-aws.json' with { type: 'json' }
import next from '../fixtures/catalog-next.json' with { type: 'json' }
import list from '../fixtures/catalog-list.json' with { type: 'json' }
import { bigCatalog } from '../fixtures/bigCatalog'

const base = (extra: Partial<CatalogMock> = {}): CatalogMock => ({ list, details: { [aws.id]: aws, [next.id]: next }, ...extra })
const talk = (page: import('@playwright/test').Page, id: string) => page.locator(`[data-id="${id}"]`)
const tray = (page: import('@playwright/test').Page) => page.getByTestId('tray')
const count = (page: import('@playwright/test').Page) => page.getByTestId('count')

test.describe('conference picker', () => {
  test('choose a conference, filter by a facet, pick talks with ctrl, shift and a lane title, then Parse', async ({ page }) => {
    const ctl = await setup(page, { conference: true, catalog: base() })
    await page.goto('/')
    await expect(page.getByText('Choose a conference, then pick talks')).toBeVisible()
    await expect(page.getByRole('button', { name: /AWS re:Invent 2026/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(count(page)).toHaveText('30 of 60 talks')                       // Has video is on at the start: half of these talks have none
    await page.getByRole('checkbox', { name: /has video/i }).uncheck()
    await expect(count(page)).toHaveText('60 of 60 talks')
    // a lane per topic, each with a colour dot next to its title
    const lanes = page.getByTestId('lane')
    expect(await lanes.count()).toBeGreaterThan(5)
    await expect(lanes.first().locator('h3 span[style]').first()).toBeVisible()

    // facet with the conference's own label and counts
    const level = aws.facets.find(f => f.field === 'level')!.distinct_values[0]
    await page.getByRole('checkbox', { name: new RegExp(`${level.value}.*${level.count}`) }).check()
    await expect(count(page)).toHaveText(`${level.count} of 60 talks`)
    await page.getByRole('button', { name: 'Clear filters' }).click()
    await expect(count(page)).toHaveText('30 of 60 talks')   // Clear goes back to the start state, which has Has video on
    await page.getByRole('checkbox', { name: /has video/i }).uncheck()   // the rest of this test picks talks across the whole list

    // plain click reads, ctrl+click picks, shift+click picks the range
    await page.getByRole('combobox', { name: 'Group by' }).selectOption('')
    await talk(page, 'aws-003').click()
    await expect(talk(page, 'aws-003').locator('p')).toBeVisible()
    await expect(talk(page, 'aws-003')).toHaveAttribute('data-selected', 'false')
    await talk(page, 'aws-003').click({ modifiers: ['Control'] })
    await expect(talk(page, 'aws-003')).toHaveAttribute('data-selected', 'true')
    await expect(talk(page, 'aws-003')).toHaveCSS('outline-style', 'solid')
    await talk(page, 'aws-007').click({ modifiers: ['Shift'] })
    await expect(tray(page)).toHaveText('5 selected · about 8 min to parse · 0 already parsed')
    // talks without a video cannot be picked
    await page.getByRole('button', { name: /^\+ \d+ more$/ }).click()   // the single lane shows 25 first
    await talk(page, 'aws-040').click({ modifiers: ['Control'] })
    await expect(tray(page)).toContainText('5 selected')
    await expect(talk(page, 'aws-040')).toContainText('no video yet')

    await page.getByRole('button', { name: 'Parse 5' }).click()
    await expect.poll(() => ctl.scans.length).toBe(1)
    expect(ctl.scans[0].video_ids).toEqual(['aws-003', 'aws-004', 'aws-005', 'aws-006', 'aws-007'].map(i => `AWS${i.slice(4).padStart(8, '0')}`))
  })

  test('a lane title picks that lane; more than 10 new talks parse the first 10 and say so', async ({ page }) => {
    const ctl = await setup(page, { conference: true, catalog: base() })
    await page.goto('/')
    const lane = page.getByTestId('lane').first()
    const name = (await lane.getAttribute('data-lane'))!
    await lane.getByRole('button', { name }).click()
    await expect(tray(page)).not.toContainText('0 selected')
    await page.getByRole('button', { name: /Select all matching \(30\)/ }).click()
    await expect(tray(page)).toContainText('30 selected')
    await expect(tray(page)).toContainText('Parse the first 10 now, the rest next')
    await page.getByRole('button', { name: 'Parse first 10' }).click()
    await expect.poll(() => ctl.scans.length).toBe(1)
    expect(ctl.scans[0].video_ids).toHaveLength(13)   // 3 already parsed + the first 10 new
    await page.getByRole('button', { name: 'Clear', exact: true }).click()
    await expect(tray(page)).toContainText('0 selected')
  })

  test('paste a link: a known conference, a playlist and a video', async ({ page }) => {
    const resolve = (url: string) =>
      url.includes('playlist') ? { kind: 'playlist', catalog: { ...next, id: 'playlist:PL1', name: 'Next playlist' } }
        : url.includes('watch') ? { kind: 'video', video_id: 'abcdefghijk' }
          : { kind: 'catalog', id: next.id }
    const ctl = await setup(page, { conference: true, catalog: base({ resolve }) })
    await page.goto('/')
    const box = page.getByLabel(/Paste a link/)
    await expect(page.getByRole('button', { name: 'playlist' })).toBeVisible()
    await box.fill('https://cloud.withgoogle.com/next'); await page.getByRole('button', { name: 'Open', exact: true }).click()
    await expect(page.getByRole('button', { name: /Cloud Next 2026/, pressed: true })).toBeVisible()
    await expect(count(page)).toHaveText('12 of 12 talks')
    await box.fill('https://www.youtube.com/playlist?list=PL1'); await page.getByRole('button', { name: 'Open', exact: true }).click()
    await expect(page.getByRole('button', { name: /Next playlist/, pressed: true })).toBeVisible()
    await box.fill('https://www.youtube.com/watch?v=abcdefghijk'); await page.getByRole('button', { name: 'Open', exact: true }).click()
    await expect(tray(page)).toContainText('1 selected')
    await page.getByRole('button', { name: 'Parse 1' }).click()
    await expect.poll(() => ctl.scans.length).toBe(1)
    expect(ctl.scans[0].video_ids).toEqual(['abcdefghijk'])
    expect(ctl.resolves).toHaveLength(3)
  })

  test('an unmapped conference can be requested', async ({ page }) => {
    const ctl = await setup(page, { conference: true, catalog: base() })
    await page.goto('/')
    await page.getByLabel(/Paste a link/).fill('https://example.org/conf')
    await page.getByLabel(/Paste a link/).press('Enter')
    await expect(page.getByText('We have not mapped this conference yet.')).toBeVisible()
    await page.getByRole('button', { name: 'Request this conference' }).click()
    await expect(page.getByText('Thanks, we will look at it.')).toBeVisible()
    expect(ctl.requests).toEqual(['https://example.org/conf'])
  })

  test('2,000 talks stay responsive: lanes are capped, search and select-all are quick', async ({ page }) => {
    await setup(page, { conference: true, catalog: { list: { conferences: [{ id: 'big', name: 'Big', organizer: 'Test', year: 2026, talks: 2000, complete: true, note: '' }] }, details: { big: bigCatalog(2000) } } })
    const t0 = Date.now()
    await page.goto('/')
    await page.getByRole('checkbox', { name: /has video/i }).uncheck()   // on at the start; this test is about the full list
    await expect(count(page)).toHaveText('2000 of 2000 talks')
    await expect(page.getByTestId('talk').first()).toBeVisible()
    expect(Date.now() - t0).toBeLessThan(5000)
    expect(await page.getByTestId('talk').count()).toBe(12 * 25)   // 25 per lane
    const t1 = Date.now()
    await page.getByLabel('Search talks').fill('talk number 1999')
    await expect(count(page)).toHaveText('1 of 2000 talks')
    expect(Date.now() - t1).toBeLessThan(2000)
    await page.getByRole('button', { name: 'Clear filters' }).click()
    const t2 = Date.now()
    await page.getByRole('button', { name: /Select all matching \(1400\)/ }).click()
    await expect(tray(page)).toContainText('1400 selected')
    expect(Date.now() - t2).toBeLessThan(2000)
    await page.getByTestId('lane').first().getByRole('button', { name: /^\+ \d+ more$/ }).click()
    expect(await page.getByTestId('talk').count()).toBeGreaterThan(12 * 25)
  })
})
