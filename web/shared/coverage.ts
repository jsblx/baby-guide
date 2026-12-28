import { includesAge, type AgeRange } from './content.ts'

/** Ages as text, and for which of them there is content. */

/** "Birth to 3 years": the ages the app says whether it has content for. */
export const LAST_MONTH = 36

export const monthsText = (number: number) => (number === 1 ? '1 month' : `${number} months`)

const rangeText = ({ start, end }: AgeRange) => (start === end ? monthsText(start) : `${start}–${end} months`)

/** The age as the source words it, or else the range in months. */
export const ageText = ({ ageLabel, age }: { ageLabel?: string; age: AgeRange }) => ageLabel ?? rangeText(age)

/** The ages, birth to LAST_MONTH, that none of `items` is for, as text. */
export function uncovered(items: { age: AgeRange }[]): string {
  const spans: AgeRange[] = []
  for (let month = 0; month <= LAST_MONTH; month++) {
    if (items.some(({ age }) => includesAge(age, month))) continue
    const last = spans.at(-1)
    if (last?.end === month - 1) last.end = month
    else spans.push({ start: month, end: month })
  }
  return spans.map(rangeText).join(', ')
}
