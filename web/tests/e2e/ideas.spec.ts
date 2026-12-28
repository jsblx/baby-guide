import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { addMonths, today } from '../../shared/dates.ts'
import { complaints, expect, expectGoodLayout, test } from './running-app.ts'

const source = { name: 'Made-up source', url: 'https://example.org/a-page', fetched: '2025-03-14' }
const idea = (id: string, from: number, to: number, area: string) => ({
  id, title: `Made-up ${id}`, area, age_months: { from, to }, steps: ['Made-up first step.', 'Made-up second step.'], source,
})

test('the ideas on a phone', async ({ page, start, folder }, info) => {
  const content = path.join(folder, 'data/content')
  mkdirSync(content, { recursive: true })
  const activities = [idea('humming', 4, 6, 'language'), idea('rolling', 4, 6, 'movement'), idea('walking', 12, 18, 'movement')]
  writeFileSync(path.join(content, 'official.json'), JSON.stringify({ format: 1, activities }))
  const found = complaints(page)
  const { origin } = await start()
  await page.request.put(`${origin}/api/profile`, { data: { name: '', birthDate: addMonths(today(), -5), dueDate: null } })

  await page.goto(`${origin}/ideas`)
  const ideas = page.getByRole('article')
  await expect(ideas).toHaveCount(2)
  await page.getByText('Made-up humming').tap()
  await expect(page.getByText('Made-up second step.').first()).toBeVisible()
  await expectGoodLayout(page)
  await page.screenshot({ path: info.outputPath('Ideas.png'), fullPage: true })

  await page.getByRole('navigation', { name: 'Areas' }).getByRole('link', { name: 'Movement' }).tap()
  await expect(ideas).toHaveCount(1)
  await page.getByLabel('Age').selectOption('12 months')
  await page.getByRole('button', { name: 'Show' }).tap()
  await expect(page.getByRole('heading', { name: 'At 12 months' })).toBeVisible()
  await expect(ideas).toContainText('Made-up walking')
  await expect(page.locator('.sources li')).toHaveText('Made-up source (example.org/a-page), fetched 14 March 2025')
  await expectGoodLayout(page)
  expect(found).toEqual([])
})
