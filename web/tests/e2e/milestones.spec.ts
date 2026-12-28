import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { addMonths, today } from '../../shared/dates.ts'
import { complaints, expect, expectGoodLayout, test } from './running-app.ts'

const source = { name: 'Made-up publisher', url: 'https://example.org/a-rather-long-address/of-a-page', fetched: '2026-12-01' }
const ages = [0, 3, 6, 9, 12].map((from) => ({ from, to: from + 2 }))
const content = {
  format: 1,
  milestones: ages.flatMap((age_months) =>
    [1, 2, 3, 4, 5, 6].map((n) => ({
      id: `m ${age_months.from}/${n}`, title: `Made-up milestone ${age_months.from}-${n}`, area: 'social', age_months, source, sample: true,
    })),
  ),
  activities: [{ id: 'i', title: 'Made-up idea', age_months: { from: 0, to: 12 }, steps: ['Step'], source, sample: true }],
  notes: [{ id: 'n', title: 'Made-up note', age_months: { from: 0, to: 12 }, body: ['Text', ['Entry']], source }],
}

function addContent(folder: string) {
  mkdirSync(path.join(folder, 'data/content'), { recursive: true })
  writeFileSync(path.join(folder, 'data/content/test.json'), JSON.stringify(content))
}

async function born(page: Page, origin: string, months: number) {
  const answer = await page.request.put(`${origin}/api/profile`, {
    data: { name: 'Sam', birthDate: addMonths(today(), -months), dueDate: null },
  })
  expect(answer.ok()).toBe(true)
}

/** Its top is at the top of the window, give or take the margin above it. */
const expectAtTop = (page: Page, selector: string) =>
  expect.poll(async () => Math.abs((await page.locator(selector).boundingBox())!.y)).toBeLessThan(40)

for (const colorScheme of ['light', 'dark'] as const) {
  test(`from Now to a milestone, and a tick that stays, ${colorScheme}`, async ({ page, start, folder }, info) => {
    const found = complaints(page)
    await page.emulateMedia({ colorScheme })
    addContent(folder)
    const { origin } = await start()
    await born(page, origin, 7)
    await page.goto(`${origin}/now`)
    await page.getByText('Show 1 more').tap()
    await expectGoodLayout(page)
    await page.screenshot({ path: info.outputPath('now.png'), fullPage: true })

    await page.getByRole('link', { name: 'Made-up milestone 6-4' }).tap()
    await expectAtTop(page, '[id="m-m~206~2F4"]')
    await page.getByRole('button', { name: 'Tick: Made-up milestone 6-4' }).tap()
    const untick = page.getByRole('button', { name: 'Untick: Made-up milestone 6-4' })
    await expect(untick).toBeVisible()
    await expectGoodLayout(page)
    await page.screenshot({ path: info.outputPath('milestones.png') })
    await page.reload()
    await expect(untick).toBeVisible()
    await page.getByRole('link', { name: 'Now', exact: true }).tap()
    await expect(page.getByText('Done · Social and emotional')).toBeVisible()
    expect(found).toEqual([])
  })
}

test('this age is found from Now, from the checklist and by its address', async ({ page, start, folder }, info) => {
  addContent(folder)
  const { origin } = await start()
  await born(page, origin, 7)
  await page.goto(`${origin}/now`)
  await page.getByRole('link', { name: 'Tick milestones' }).tap()
  await expectAtTop(page, '#now')
  await page.goto(`${origin}/milestones`)
  await page.screenshot({ path: info.outputPath('top.png') })
  await page.getByRole('link', { name: 'Go to this age' }).tap()
  await expectAtTop(page, '#now')
  await page.goto('about:blank')
  await page.goto(`${origin}/milestones#now`)
  await expectAtTop(page, '#now')
})

test('a double tap ticks once', async ({ page, start, folder }) => {
  addContent(folder)
  const { origin } = await start()
  await page.goto(`${origin}/milestones`)
  const box = (await page.getByRole('button', { name: 'Tick: Made-up milestone 0-1' }).boundingBox())!
  // Where the button to untick appears.
  const [x, y] = [box.x + box.width - 20, box.y + box.height / 2]
  await page.touchscreen.tap(x, y)
  await page.waitForTimeout(150)
  await page.touchscreen.tap(x, y)
  await page.waitForTimeout(300)
  await expect(page.getByRole('button', { name: 'Untick: Made-up milestone 0-1' })).toBeVisible()
})
