import { expect, test } from '@playwright/test'
import { setup } from './mocks'

test('marks are kept by topic name, shared between Conference and Single video, and survive a reload', async ({ page }) => {
  await setup(page, { conference: true })
  await page.goto('/')
  await expect(page.getByText('Talks ranked for you')).toBeVisible()
  const chip = (name: string) => page.locator('span.inline-flex', { hasText: name }).first()
  await page.getByRole('button', { name: 'See all 5 topics' }).click()
  await chip('Agent Guardrails').getByTitle('I know this').click()
  await expect(chip('Agent Guardrails').getByTitle(/I know this/)).toHaveAttribute('aria-pressed', 'true')

  await page.getByRole('button', { name: '② Single video' }).click()
  await page.getByLabel('Talk').selectOption('vidAAAAAAA1')
  const topics = page.getByRole('button', { name: /Your topics/ })
  await expect(topics).toContainText('1 ✓')
  await expect(page.getByRole('button', { name: /^Agent Guardrails at / })).toHaveCSS('background-color', 'rgb(76, 199, 119)')
  if ((await topics.getAttribute('aria-expanded')) !== 'true') await topics.click()
  await chip('Amazon Bedrock').getByTitle('I want to learn this').click()
  await expect(topics).toContainText('1 ★')

  await page.getByRole('button', { name: '① Conference' }).click()
  await expect(chip('Amazon Bedrock').getByTitle(/I want to learn this/)).toHaveAttribute('aria-pressed', 'true')
  expect(JSON.parse((await page.evaluate(() => localStorage.getItem('clipestry-marks')))!)).toEqual({ 'agent guardrails': 'known', 'amazon bedrock': 'want' })

  await page.reload()
  await page.getByRole('button', { name: 'See all 5 topics' }).click()
  await expect(chip('Agent Guardrails').getByTitle(/I know this/)).toHaveAttribute('aria-pressed', 'true')
  await expect(chip('Amazon Bedrock').getByTitle(/I want to learn this/)).toHaveAttribute('aria-pressed', 'true')
})

test('Conference "Open in Single video" opens that talk', async ({ page }) => {
  await setup(page, { conference: true })
  await page.goto('/')
  await page.getByRole('button', { name: 'Open in Single video →' }).first().click()
  await expect(page.getByRole('button', { name: /Your topics/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Next trigger/ })).toBeVisible()
})
