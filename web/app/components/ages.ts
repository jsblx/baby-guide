import { includesAge, type AgeRange } from '../../shared/content.ts'

/** "Birth to 3 years": the ages the app says whether it has content for. */
export const LAST_MONTH = 36

function monthsText(start: number, end: number) {
  if (start !== end) return `${start}–${end} months`
  return start === 1 ? '1 month' : `${start} months`
}

/** The age as the source words it, or else the range in months. */
export const ageText = ({ age, ageLabel }: { age: AgeRange; ageLabel?: string }) =>
  ageLabel ?? monthsText(age.start, age.end)

/** The ages, birth to LAST_MONTH, that none of `items` is for, as text; empty if there are none. */
export function uncovered(items: { age: AgeRange }[]): string {
  const spans: [number, number][] = []
  for (let month = 0; month <= LAST_MONTH; month += 1) {
    if (items.some(({ age }) => includesAge(age, month))) continue
    const last = spans.at(-1)
    if (last?.[1] === month - 1) last[1] = month
    else spans.push([month, month])
  }
  return spans.map(([start, end]) => monthsText(start, end)).join(', ')
}
