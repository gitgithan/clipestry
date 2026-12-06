import { expect, test } from '@playwright/test'
import { finishSpeech, history, openTalk, play, seeks, setTime, setup, slot, speechBusy, PLAY_EVENTS } from './mocks'

const MARKS = { 'agent guardrails': 'want', 'event sourcing': 'known' }
const clock = (page: import('@playwright/test').Page) => page.locator('span.font-mono', { hasText: ' / 10:00' })
const nowHeading = (page: import('@playwright/test').Page) => page.locator('aside h2').first()

test.describe('woven timeline', () => {
  test('one topic thread, segments coloured by marks; hover shows time and name above the thread', async ({ page }) => {
    await setup(page, { marks: MARKS })
    await openTalk(page)
    const seg = (name: string) => page.getByRole('button', { name: new RegExp(`^${name} at `) })
    for (const n of ['Serverless Basics', 'Event Sourcing', 'Amazon Bedrock', 'Agent Guardrails', 'Trainium Chips', 'Data Center Cooling']) await expect(seg(n)).toHaveCount(1)
    // all six segments sit on one thread (same vertical centre)
    const ys = await Promise.all(['Serverless Basics', 'Trainium Chips'].map(async n => { const b = (await seg(n).boundingBox())!; return Math.round(b.y + b.height / 2) }))
    expect(ys[0]).toBe(ys[1])
    await expect(seg('Agent Guardrails')).toHaveCSS('background-color', 'rgb(240, 164, 58)')   // ★ want
    await expect(seg('Event Sourcing')).toHaveCSS('background-color', 'rgb(76, 199, 119)')    // ✓ know
    await expect(seg('Serverless Basics')).toHaveCSS('background-color', 'rgb(138, 128, 112)') // unmarked

    const label = page.locator('[aria-live="polite"]')
    await seg('Agent Guardrails').hover()
    await expect(label).toHaveText('4:20 Agent Guardrails')
    await page.getByTitle(/^⚠ Legacy superseded at 2:40/).hover()
    await expect(label).toHaveText('2:40 Hand-built model hosting')
    await page.getByTitle(/^★ You wanted this at 4:20/).hover()
    await expect(label).toHaveText('4:20 Agent Guardrails')
  })

  test('clicking a trigger dot seeks the player and fires that alert', async ({ page }) => {
    const ctl = await setup(page, { marks: MARKS })
    await openTalk(page)
    await page.getByTitle(/^⚠ Legacy superseded at 2:40/).click()
    await expect(slot(page)).toContainText('Bedrock replaces hand-built hosting')
    await expect(slot(page).getByRole('img', { name: 'Legacy superseded' })).toHaveAttribute('title', 'Legacy superseded')
    expect((await seeks(page)).at(-1)).toBe(160)
    await expect(clock(page)).toHaveText('2:40 / 10:00')
    expect(ctl.ticks.some(t => t.trigger === 'ls:s1')).toBe(true)
    // the personal dots fire their own trigger
    await page.getByTitle(/^✓ Familiar ground at 1:00/).click()
    await expect(slot(page)).toContainText('You know Event Sourcing')
    expect(ctl.ticks.some(t => t.trigger === 'rk:c2')).toBe(true)
  })
})

test.describe('alert slot and queue', () => {
  test('alerts arriving during playback queue; when the voice finishes the next takes the slot; Stop voice drops the waiting ones', async ({ page }) => {
    const ctl = await setup(page)
    await openTalk(page)
    await expect(page.getByRole('button', { name: /Stop voice/ })).toBeDisabled()   // idle: nothing speaking, nothing queued
    ctl.playback.push(PLAY_EVENTS.early, PLAY_EVENTS.mid, PLAY_EVENTS.late)
    await play(page)
    await expect(slot(page)).toContainText('Serverless has a history')
    await expect(page.getByRole('button', { name: /Stop voice/ })).toBeEnabled()
    await expect(slot(page)).toContainText('🔊 speaking')
    await expect(slot(page).getByRole('button', { name: /Next ›\s*\+2 waiting/ })).toBeVisible()
    await expect(history(page)).not.toContainText('Old hosting is gone')
    await finishSpeech(page)
    await expect(slot(page)).toContainText('Old hosting is gone')
    await expect(slot(page).getByRole('button', { name: /\+1 waiting/ })).toBeVisible()
    await expect(history(page)).toContainText('Serverless has a history')
    await page.getByRole('button', { name: /Stop voice/ }).click()
    await expect(slot(page).getByRole('button', { name: /Next ›/ })).toHaveCount(0)
    await expect(slot(page)).toContainText('Old hosting is gone')
    await expect(slot(page)).toContainText('said')
    expect(await speechBusy(page)).toBe(false)
    await expect(history(page)).toContainText('Trainium is coming up')   // dropped from the queue: never takes the slot
    await page.waitForTimeout(500)
    await expect(slot(page)).not.toContainText('Trainium is coming up')
  })

  test('an alert you ask for takes the slot at once and the old one goes to history', async ({ page }) => {
    await setup(page, { marks: MARKS })
    await openTalk(page)
    await page.getByRole('button', { name: /Next trigger/ }).click()
    await expect(slot(page)).toContainText('You know Event Sourcing')
    await expect(slot(page)).toContainText('🔊 speaking')
    await page.getByTitle(/^★ You wanted this at 4:20/).click()
    await expect(slot(page)).toContainText('You wanted Agent Guardrails')
    await expect(slot(page).getByRole('button', { name: /Next ›/ })).toHaveCount(0)
    await expect(history(page)).toContainText('You know Event Sourcing')
    await expect.poll(() => page.evaluate(() => (window as any).__speech.spoken.at(-1))).toBe('You wanted Agent Guardrails')
  })

  test('muted: an alert waits until Next or ×; × removes; Clear all empties everything', async ({ page }) => {
    const ctl = await setup(page)
    await openTalk(page)
    await page.getByRole('button', { name: /Mute voice/ }).click()
    ctl.playback.push(PLAY_EVENTS.early, PLAY_EVENTS.mid, PLAY_EVENTS.late)
    await play(page)
    await expect(slot(page)).toContainText('Serverless has a history')
    await expect(slot(page)).toContainText('muted')
    await expect(slot(page).getByRole('button', { name: /\+2 waiting/ })).toBeVisible()
    await page.waitForTimeout(1500)
    await expect(slot(page)).toContainText('Serverless has a history')   // still waiting for you
    expect(await page.evaluate(() => (window as any).__speech.spoken.length)).toBe(0)
    await slot(page).getByRole('button', { name: /Next ›/ }).click()
    await expect(slot(page)).toContainText('Old hosting is gone')
    await expect(history(page)).toContainText('Serverless has a history')
    await slot(page).getByRole('button', { name: 'Remove this alert' }).click()
    await expect(slot(page)).toContainText('Trainium is coming up')
    await expect(page.getByText('Old hosting is gone')).toHaveCount(0)
    await page.getByRole('button', { name: 'Clear all' }).click()
    await expect(slot(page)).toContainText('Alerts appear here')
    await expect(history(page)).toContainText('Alerts move here')
    await expect(page.getByRole('button', { name: 'Clear all' })).toHaveCount(0)
  })

  test('Earlier alerts are sorted by talk time', async ({ page }) => {
    const ctl = await setup(page)
    await openTalk(page)
    ctl.playback.push(PLAY_EVENTS.late, PLAY_EVENTS.early, PLAY_EVENTS.mid)
    await play(page)
    await expect(slot(page).getByRole('button', { name: /\+2 waiting/ })).toBeVisible()
    await finishSpeech(page)
    await expect(slot(page)).toContainText('Serverless has a history')
    await finishSpeech(page)
    await expect(slot(page)).toContainText('Old hosting is gone')
    const rows = history(page).locator('button[title^="Click to jump"]')
    await expect(rows).toHaveCount(2)
    await expect(rows.nth(0)).toContainText('0:20')
    await expect(rows.nth(0)).toContainText('Serverless has a history')
    await expect(rows.nth(1)).toContainText('6:40')
  })

  test('the slot does not move: first alert, Clear all appearing, analogy loading', async ({ page }) => {
    await setup(page, { analogyMs: 400 })
    await openTalk(page)
    const top = () => slot(page).evaluate(e => e.getBoundingClientRect().top)
    const t0 = await top()
    await page.getByRole('button', { name: /Next trigger/ }).click()
    await expect(slot(page)).toContainText('You know Event Sourcing')
    await expect(page.getByRole('button', { name: 'Clear all' })).toBeVisible()
    expect(await top()).toBe(t0)
    await page.getByRole('button', { name: /Explain this in terms I know/ }).click()
    await expect(page.getByText('Finding a bridge from what you know…')).toBeVisible()
    expect(await top()).toBe(t0)
    await expect(page.getByText(/In your terms, like Kafka/)).toBeVisible()
    expect(await top()).toBe(t0)
  })
})

test.describe('Now card and Around this idea', () => {
  test('follows the video, not the spoken alert; shows Before → Now and From', async ({ page }) => {
    const ctl = await setup(page)
    await openTalk(page)
    await setTime(page, 100)
    await expect(nowHeading(page)).toHaveText('Event Sourcing')
    await expect(page.getByRole('button', { name: /From: Event Sourcing Paper/ })).toBeVisible()
    ctl.playback.push(PLAY_EVENTS.late)   // an alert about Trainium Chips while the video is on Event Sourcing
    await play(page)
    await expect(slot(page)).toContainText('Trainium is coming up')
    await expect(nowHeading(page)).toHaveText('Event Sourcing')
    await setTime(page, 200)
    await expect(nowHeading(page)).toHaveText('Amazon Bedrock')
    await expect(page.getByTitle(/^Before: Hand-built model hosting/)).toBeVisible()
    await expect(page.locator('s', { hasText: 'Hand-built model hosting' }).first()).toBeVisible()
    const around = page.getByRole('region', { name: 'Around this idea' })
    const rowOf = (label: string) => around.locator('span', { hasText: label }).locator('xpath=following-sibling::div[1]')
    await expect(rowOf('BUILDS ON')).toContainText('Event Sourcing')
    await expect(rowOf('BUILDS ON')).toContainText('Serverless Basics')
    await expect(rowOf('LEADS TO')).toContainText('Agent Guardrails')
    await expect(rowOf('LEADS TO')).toContainText('Trainium Chips')
    await expect(rowOf('BUILDS ON')).not.toContainText('Trainium')
  })

  test('after a jump the player\'s stale time does not overwrite the target', async ({ page }) => {
    await setup(page)
    await openTalk(page)
    await setTime(page, 30)
    await expect(clock(page)).toHaveText('0:30 / 10:00')
    await page.evaluate(() => { (window as any).__lag = true })   // the player keeps reporting 0:30 for a while
    await page.getByRole('button', { name: /^Agent Guardrails at 4:20/ }).click()
    await expect(clock(page)).toHaveText('4:20 / 10:00')
    await page.waitForTimeout(1500)   // six polls of the stale player
    await expect(clock(page)).toHaveText('4:20 / 10:00')
    await expect(nowHeading(page)).toHaveText('Agent Guardrails')
    // once the player reaches the target, its own time is trusted again
    await page.evaluate(() => { (window as any).__lag = false; (window as any).__player.t = 261 })
    await expect(clock(page)).toHaveText('4:21 / 10:00')
    await setTime(page, 300)
    await expect(clock(page)).toHaveText('5:00 / 10:00')
  })

  test('the first Next trigger before the player is ready still lands once it is', async ({ page }) => {
    await setup(page)
    await openTalk(page, { readyDelay: 1500 })
    await page.getByRole('button', { name: /Next trigger/ }).click()
    await expect(slot(page)).toContainText('You know Event Sourcing')
    expect(await seeks(page)).toEqual([])   // the player is not ready yet: nothing sent
    await expect.poll(() => seeks(page)).toEqual([60])
    await page.waitForTimeout(600)
    await expect(clock(page)).toHaveText('1:00 / 10:00')
  })

  test('‹ › in the Now card browse topics without moving the video', async ({ page }) => {
    await setup(page)
    await openTalk(page)
    await setTime(page, 100)
    await expect(nowHeading(page)).toHaveText('Event Sourcing')
    const before = (await seeks(page)).length
    await page.getByRole('button', { name: /^Amazon Bedrock ›/ }).click()
    await expect(nowHeading(page)).toHaveText('Amazon Bedrock')
    await page.waitForTimeout(600)
    await expect(nowHeading(page)).toHaveText('Amazon Bedrock')   // stays on the browsed topic while the video plays on
    expect((await seeks(page)).length).toBe(before)
    await expect(clock(page)).toHaveText('1:40 / 10:00')
  })
})

test.describe('map mode keys', () => {
  test('M toggles the map, Esc closes it, ignored while typing', async ({ page }) => {
    await setup(page)
    await openTalk(page)
    const back = page.getByRole('button', { name: /Back to video · Esc/ })
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.keyboard.press('m')
    await expect(back).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(back).toHaveCount(0)
    await page.keyboard.press('M')
    await expect(back).toBeVisible()
    // nodes carry the kind as an icon (name on hover, explained in the legend); a superseded name is struck through in red
    await expect(page.locator('.react-flow__node').getByText(/^(CONCEPT|TECHNIQUE|SERVICE)$/i)).toHaveCount(0)
    await expect(page.locator('.react-flow__node').getByRole('img', { name: 'Service' }).first()).toBeVisible()
    await expect(page.locator('.react-flow__node s', { hasText: 'Hand-built model hosting' })).toHaveCSS('color', 'rgb(241, 106, 95)')
    await page.keyboard.press('m')
    await expect(back).toHaveCount(0)
    await page.getByRole('button', { name: '+ Another video' }).click()
    const input = page.getByPlaceholder(/Paste a YouTube link/)
    await input.click()
    await page.keyboard.type('m')
    await expect(input).toHaveValue('m')
    await expect(back).toHaveCount(0)
  })
})
