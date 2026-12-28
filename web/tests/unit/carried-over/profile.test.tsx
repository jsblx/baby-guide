// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, test } from 'vitest'
import { currentAge } from '../../../shared/ages.ts'
import { addDays, addMonths } from '../../../shared/dates.ts'
import type { ProfileAnswer } from '../../../shared/profile.ts'
import { TODAY } from '../test-app.ts'
import { openCase, type Case } from './support.tsx'

describe('AgeTest', () => {
  const age = ({ birth = null, due = null, today = '2026-12-28' }: { birth?: string | null; due?: string | null; today?: string }) =>
    currentAge(birth, due, today)!.text

  test('test_age_after_birth', () => {
    expect(age({ birth: '2026-12-28' })).toBe('Born today')
    expect(age({ birth: '2026-12-27' })).toBe('1 day old')
    expect(age({ birth: '2026-12-11' })).toBe('2 weeks, 3 days old')
    expect(age({ birth: '2026-09-28' })).toBe('3 months old')
    expect(age({ birth: '2026-09-29' })).toBe('2 months, 29 days old')
    expect(age({ birth: '2024-11-20' })).toBe('2 years, 1 month old')
  })

  test('test_month_ends', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28')
    expect(age({ birth: '2027-01-31', today: '2027-02-28' })).toBe('1 month old')
    expect(age({ birth: '2027-01-31', today: '2027-03-01' })).toBe('1 month, 1 day old')
    expect(age({ birth: '2028-02-29', today: '2029-02-28' })).toBe('12 months old')
  })

  test('test_before_birth', () => {
    expect(age({ due: '2027-01-12' })).toBe('Due in 2 weeks, 1 day')
    expect(age({ due: '2026-12-28' })).toBe('Due today')
    expect(age({ due: '2026-12-25' })).toBe('3 days past the due date')
  })

  test('test_birth_date_wins_and_nothing_means_no_age', () => {
    expect(age({ birth: '2026-12-27', due: '2027-03-01' })).toBe('1 day old')
    expect(currentAge(null, null, '2026-12-28')).toBeNull()
  })
})

describe('SettingsTest', () => {
  let app: Case
  beforeEach(async () => {
    app = await openCase()
  })

  const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label)
  /** What is in the fields of the open Settings page: the name, the birth date and the due date. */
  const fields = () =>
    ["Baby's name (optional)", 'Birth date (optional)', 'Due date (optional, used until there is a birth date)'].map(
      (label) => field(label).value,
    )

  test('test_saved_profile_is_shown_with_its_age_after_a_restart', async () => {
    const birthDate = addDays(TODAY, -10)
    expect((await app.settings({ name: 'Sam <3', birthDate })).status).toBe(200)
    await app.restart()
    for (const address of ['/now', '/settings']) {
      const page = await app.page(address)
      expect(page.text, address).toContain('1 week, 3 days old')
      // In Settings the name is in its field, as an attribute, where only "&" and quotes are escaped.
      if (address === '/now') expect(page.html).toContain('Sam &lt;3')
      else expect(field("Baby's name (optional)").value).toBe('Sam <3')
    }
    await app.page('/settings')
    expect(field('Birth date (optional)').getAttribute('value')).toBe(birthDate)
    expect(fields()).toEqual(['Sam <3', birthDate, ''])
  })

  // Not in the Python app, whose form always sent every field: here the page puts the fields together.
  test('saving only a new name keeps the saved dates', async () => {
    const [birthDate, dueDate] = [addDays(TODAY, -10), addDays(TODAY, -3)]
    expect((await app.settings({ name: 'Sam', birthDate, dueDate })).status).toBe(200)
    await app.restart()
    await app.page('/settings')
    expect(fields()).toEqual(['Sam', birthDate, dueDate])
    fireEvent.change(field("Baby's name (optional)"), { target: { value: 'Alex' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Saved.')).toBeTruthy()
    expect(fields()).toEqual(['Alex', birthDate, dueDate])
    await app.restart()
    expect(await app.get<ProfileAnswer>('/api/profile')).toMatchObject({ name: 'Alex', birthDate, dueDate })
  })

  test('test_due_date_only', async () => {
    await app.settings({ dueDate: addDays(TODAY, 14) })
    expect((await app.page('/now')).text).toContain('Due in 2 weeks')
  })

  test('test_everything_is_optional_and_can_be_cleared', async () => {
    await app.settings({ name: 'Sam', birthDate: TODAY })
    expect((await app.settings()).status).toBe(200)
    const page = await app.page('/now')
    expect(page.text).toContain('Your baby')
    expect(page.text).toContain('Add a birth date or due date')
  })

  test('test_bad_input_is_refused_and_nothing_is_changed', async () => {
    await app.settings({ name: 'Kept' })
    const empty = { name: '', birthDate: '', dueDate: '' }
    for (const sent of [
      { ...empty, birthDate: addDays(TODAY, 1) },
      { ...empty, birthDate: '2026-02-30' },
      { ...empty, dueDate: '20260101' },
      { ...empty, name: 'x'.repeat(81) },
      {},
    ]) {
      expect((await app.sendJson('PUT', '/api/profile', sent)).status, JSON.stringify(sent)).toBe(400)
    }
    expect((await app.page('/now')).text).toContain('Kept')
  })
})
