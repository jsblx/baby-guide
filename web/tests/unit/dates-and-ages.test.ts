import { expect, test } from 'vitest'
import { currentAge } from '../../shared/ages.ts'
import { addDays, addMonths, dayText, isDay, today } from '../../shared/dates.ts'

const TODAY = '2026-12-28'
const age = (birth: string | null, due: string | null = null, day = TODAY) => currentAge(birth, due, day)?.text

test('the age after birth', () => {
  expect(age('2026-12-28')).toBe('Born today')
  expect(age('2026-12-27')).toBe('1 day old')
  expect(age('2026-12-11')).toBe('2 weeks, 3 days old')
  expect(age('2026-09-28')).toBe('3 months old')
  expect(age('2026-09-29')).toBe('2 months, 29 days old')
  expect(age('2024-11-20')).toBe('2 years, 1 month old')
})

test('the ends of months', () => {
  expect(addMonths('2027-01-31', 1)).toBe('2027-02-28')
  expect(addMonths('2027-01-31', -2)).toBe('2026-11-30')
  expect(age('2027-01-31', null, '2027-02-28')).toBe('1 month old')
  expect(age('2027-01-31', null, '2027-03-01')).toBe('1 month, 1 day old')
  expect(age('2028-02-29', null, '2029-02-28')).toBe('12 months old')
})

test('before birth', () => {
  expect(age(null, '2027-01-12')).toBe('Due in 2 weeks, 1 day')
  expect(age(null, '2026-12-28')).toBe('Due today')
  expect(age(null, '2026-12-25')).toBe('3 days past the due date')
  expect(currentAge(null, '2027-01-12', TODAY)).toMatchObject({ born: false, months: null, days: null })
})

test('a birth date wins, and without a date there is no age', () => {
  expect(currentAge('2026-12-27', '2027-03-01', TODAY)).toEqual({ text: '1 day old', born: true, months: 0, days: 1 })
  expect(currentAge(null, null, TODAY)).toBeNull()
  expect(currentAge('2026-12-29', '2027-03-01', TODAY)).toBeNull()
})

test('only real days count, and days are shown and moved as they are', () => {
  expect(['2026-02-28', '2028-02-29'].map(isDay)).toEqual([true, true])
  expect(['2026-02-29', '2026-13-01', '20260101', '2026-1-1', '0000-01-01', ''].some(isDay)).toBe(false)
  expect(addDays('2027-03-01', -1)).toBe('2027-02-28')
  expect(dayText('2026-12-08')).toBe('8 December 2026')
  expect(today(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
})
