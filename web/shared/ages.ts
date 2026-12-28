import { addMonths, daysBetween, parts } from './dates.ts'

/** Works out a baby's age, or the time left until the due date. */

export interface Age {
  text: string
  born: boolean
  /** Completed calendar months and days since birth; null before birth. */
  months: number | null
  days: number | null
}

const count = (number: number, unit: string) => `${number} ${unit}${number === 1 ? '' : 's'}`

const join = (first: number, unit: string, second: number, smallUnit: string) =>
  second ? `${count(first, unit)}, ${count(second, smallUnit)}` : count(first, unit)

/** Up to a month: "2 weeks, 3 days", or only days in the first week. */
function weeksText(days: number) {
  const weeks = Math.floor(days / 7)
  return weeks ? join(weeks, 'week', days % 7, 'day') : count(days, 'day')
}

/** Null if there is no date to work from. A birth date wins over a due date. */
export function currentAge(birthDate: string | null, dueDate: string | null, today: string): Age | null {
  if (birthDate) return birthDate <= today ? bornAge(birthDate, today) : null
  return dueDate ? dueAge(dueDate, today) : null
}

function bornAge(birth: string, today: string): Age {
  const [birthYear, birthMonth] = parts(birth)
  const [year, month] = parts(today)
  let months = (year - birthYear) * 12 + month - birthMonth
  if (addMonths(birth, months) > today) months -= 1
  const days = daysBetween(birth, today)
  let text
  if (days === 0) text = 'Born today'
  else if (months === 0) text = `${weeksText(days)} old`
  else if (months < 24) text = `${join(months, 'month', daysBetween(addMonths(birth, months), today), 'day')} old`
  else text = `${join(Math.floor(months / 12), 'year', months % 12, 'month')} old`
  return { text, born: true, months, days }
}

function dueAge(due: string, today: string): Age {
  const left = daysBetween(today, due)
  let text
  if (left > 0) text = `Due in ${weeksText(left)}`
  else if (left === 0) text = 'Due today'
  else text = `${count(-left, 'day')} past the due date`
  return { text, born: false, months: null, days: null }
}
