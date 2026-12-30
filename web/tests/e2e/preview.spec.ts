import { cpSync, existsSync } from 'node:fs'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { EXAMPLE_NAME } from '../../server/examples.ts'
import { saveProfile } from '../../server/profile.ts'
import { openData } from '../../server/start.ts'
import { addDays, today } from '../../shared/dates.ts'
import type { ProfileAnswer } from '../../shared/profile.ts'
import { complaints, expect, expectGoodLayout, test, web } from './running-app.ts'

const FETCHING = 'Fetching milestones and ideas from official health sources'

/** The app itself is there at once: no sign-in or code comes first. */
async function open(page: Page, origin: string) {
  const answer = await page.goto(origin)
  expect(answer?.status()).toBe(200)
  await expect(page.getByLabel('Sign-in code')).toHaveCount(0)
  await expect(page.getByRole('navigation')).not.toHaveCount(0)
  await expect(page.getByRole('heading', { name: EXAMPLE_NAME })).toBeVisible()
  await expect(page.getByText(/^6 months, \d+ days old$/)).toBeVisible()
}

test('the preview opens straight into the app, and never opens real data or the network', async ({ page, start, folder }) => {
  const real = path.join(folder, 'real')
  const { origin, port, output } = await start({
    preview: true,
    args: ['--port', '1', '--data-dir', real, '--api-only'],
  })
  await open(page, origin)
  const found = complaints(page)
  await page.reload()
  await expect(page.getByRole('heading', { name: EXAMPLE_NAME })).toBeVisible()
  expect(found).toEqual([])

  expect(output()).toContain(`is running at http://127.0.0.1:${port}\n`)
  // It answers while the sources are still being asked, and says so.
  for (const screen of ['now', 'milestones', 'ideas']) {
    await page.goto(`${origin}/${screen}`)
    await expect(page.getByRole('status')).toContainText(FETCHING)
  }
  expect(existsSync(path.join(folder, 'home/preview-data/app.db'))).toBe(true)
  expect(existsSync(real)).toBe(false)
})

test('milestones and ideas appear by themselves, and a source that failed is named', async ({ page, start }, info) => {
  const { origin } = await start({ preview: true, script: path.join(import.meta.dirname, 'preview-with-stand-ins.ts') })
  await open(page, origin)
  const found = complaints(page)
  const status = page.getByRole('status')
  await expect(status).toContainText(FETCHING)
  await page.screenshot({ path: info.outputPath('fetching.png'), fullPage: true })
  // From here on no page is loaded again.
  await expect(page.getByRole('heading', { name: 'Wave 6 months Wiggl' })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('heading', { name: 'Spoon in a tin' })).toBeVisible()
  await expect(status).toHaveText(
    'Could not fetch from: MedlinePlus, National Library of Medicine. Restart the preview to try again.',
  )
  await expectGoodLayout(page)
  await page.screenshot({ path: info.outputPath('fetched.png'), fullPage: true })
  await page.getByRole('link', { name: 'Milestones', exact: true }).tap()
  await expect(page.getByText(/^3 done/)).toBeVisible()
  expect(found).toEqual([])
})

test('every start has a made-up baby of six months, also over an older preview', async ({ start, folder }) => {
  const data = path.join(folder, 'home/preview-data')
  const older = await openData(data, today)
  saveProfile(older.context.db, { name: EXAMPLE_NAME, birthDate: addDays(today(), -21), dueDate: null })
  older.context.db.close()

  const { origin } = await start({ preview: true })
  const answer = await fetch(`${origin}/api/profile`)
  expect(((await answer.json()) as ProfileAnswer).age?.months).toBe(6)
})

test('one command installs, builds and starts the preview in a fresh copy with an empty home', async ({ page, start, folder }) => {
  test.setTimeout(600_000) // it fetches the packages
  const copy = path.join(folder, 'copy/web')
  const left = ['node_modules', 'build', 'data', '.react-router', 'test-results', 'playwright-report']
  cpSync(web, copy, { recursive: true, filter: (file) => !left.includes(path.relative(web, file)) && path.basename(file) !== 'node_modules' })
  const { origin } = await start({ preview: true, script: path.join(copy, 'scripts/start.ts') })
  await open(page, origin)
})
