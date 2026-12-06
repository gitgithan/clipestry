import { expect, test } from '@playwright/test'
import { setup } from './mocks'

test('feedback: pick a kind, write, send once; nothing is sent before Send', async ({ page }) => {
  const ctl = await setup(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Feedback' }).click()
  const send = page.getByRole('button', { name: 'Send', exact: true })
  await expect(send).toBeDisabled()
  await page.getByRole('button', { name: 'A conference to add' }).click()
  await page.getByPlaceholder('https://…').fill('https://example.org/conf2027')
  await page.getByRole('textbox', { name: /Tell us more/ }).fill('Please add Conf 2027, the security track')
  await page.getByRole('button', { name: '4 of 5' }).click()
  expect(ctl.feedback).toHaveLength(0)
  await send.click()
  await expect(page.getByText('Thank you. The developer reads every note.')).toBeVisible()
  expect(ctl.feedback).toEqual([{ kind: 'conference', text: 'Please add Conf 2027, the security track', area: null, rating: 4, url: 'https://example.org/conf2027' }])
})
