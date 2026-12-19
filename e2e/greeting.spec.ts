import { expect, test } from '@playwright/test'

import { BASE_URL } from './server'

// Every other spec skips the arrival cards, seeded in the config. This one
// arrives as a player who has been before: past the first-visit tutorial,
// which takes the card's place on that one visit (tutorial.spec.ts), and
// greeted by the card the first time after it.
test.use({
  storageState: {
    cookies: [],
    origins: [{ origin: BASE_URL, localStorage: [{ name: 'properties-game:tutorial-done', value: 'true' }] }],
  },
})

test('a player who has never seen the rules is shown them, once', async ({ page }) => {
  await page.goto('/')

  const sheet = page.getByRole('dialog')
  await expect(sheet).toBeVisible()
  await expect(sheet.getByRole('listitem')).toHaveCount(5)

  // In the middle of the screen, not hanging off the question mark.
  const card = (await page.locator('.greeting__card').boundingBox())!
  const view = page.viewportSize()!
  const middle = card.x + card.width / 2
  expect(Math.abs(middle - view.width / 2)).toBeLessThan(2)
  expect(card.width).toBeGreaterThan(400)

  // It does not follow the pointer the way the panel normally does: a greeting
  // that vanishes before it is read is no greeting.
  await page.mouse.move(640, 400)
  await expect(sheet).toBeVisible()

  await page.getByRole('button', { name: 'Got it' }).click()
  await expect(sheet).toBeHidden()

  // And not again next time.
  await page.reload()
  await expect(page.locator('.bubble').first()).toBeVisible()
  await expect(page.getByRole('dialog')).toBeHidden()
})

test('and the panel still answers the question mark afterwards', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Got it' }).click()

  await page.getByRole('button', { name: 'How to play' }).hover()
  await expect(page.getByRole('dialog')).toBeVisible()
})
