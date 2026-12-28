import { APP_NAME } from '../../shared/config.ts'
import { addDays, today } from '../../shared/dates.ts'
import { complaints, expect, expectGoodLayout, test } from './running-app.ts'

const SCREENS = ['Now', 'Milestones', 'Memories', 'Ideas']

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the screens on a phone, ${colorScheme}`, async ({ page, start }, info) => {
    const found = complaints(page)
    await page.emulateMedia({ colorScheme })
    const { origin } = await start()
    await page.goto(origin)
    await expect(page).toHaveURL(`${origin}/now`)
    // Set up for a phone, under the app's name when it is put on the home screen.
    const meta = (name: string) => page.locator(`meta[name="${name}"]`)
    await expect(meta('viewport')).toHaveAttribute('content', /width=device-width.*viewport-fit=cover/)
    await expect(meta('apple-mobile-web-app-title')).toHaveAttribute('content', APP_NAME)
    const bar = page.getByRole('navigation', { name: 'Screens' })
    await expect(bar.getByRole('link')).toHaveText(SCREENS)
    for (const title of SCREENS) {
      await bar.getByRole('link', { name: title }).tap()
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
      await expect(page).toHaveTitle(`${title} · ${APP_NAME}`)
      await expect(bar.locator('[aria-current=page]')).toHaveText(title)
      await expectGoodLayout(page)
      await page.screenshot({ path: info.outputPath(`${title}.png`) })
    }
    await page.getByRole('link', { name: 'Settings' }).tap()
    await expect(page.getByRole('button', { name: 'Save' })).toBeVisible()
    await expectGoodLayout(page)
    await page.screenshot({ path: info.outputPath('Settings.png') })
    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    expect(background).toBe(colorScheme === 'light' ? 'rgb(250, 247, 242)' : 'rgb(23, 22, 26)')
    // Also when a page is opened by its address.
    await page.goto(`${origin}/no/such/page`)
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()
    expect(found).toEqual([])
  })
}

test('the profile is saved, with the age', async ({ page, start }) => {
  const { origin } = await start()
  await page.goto(`${origin}/settings`)
  await page.getByLabel("Baby's name").fill('Sam <3')
  await page.getByLabel('Birth date (optional)').fill(addDays(today(), 1))
  await page.getByRole('button', { name: 'Save' }).tap()
  await expect(page.getByRole('alert')).toContainText('cannot be in the future')
  await page.getByLabel('Birth date (optional)').fill(addDays(today(), -10))
  await page.getByRole('button', { name: 'Save' }).tap()
  await expect(page.getByRole('status')).toHaveText('Saved.')
  await expect(page.getByText('1 week, 3 days old')).toBeVisible()
  await page.getByRole('link', { name: 'Now' }).tap()
  await expect(page.getByRole('heading', { name: 'Sam <3' })).toBeVisible()
  await page.reload()
  await expect(page.getByText('1 week, 3 days old')).toBeVisible()
})
