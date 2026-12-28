/** Days as text (YYYY-MM-DD), so that no time zone can move them. */

const DAY = 86_400_000
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

const pad = (number: number, length = 2) => String(number).padStart(length, '0')
const toDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** Whether the text is a real day, written YYYY-MM-DD. */
export function isDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || text.startsWith('0000')) return false
  const ms = Date.parse(text)
  return !Number.isNaN(ms) && toDay(ms) === text
}

/** The day by the clock of this device or computer. */
export const today = (now = new Date()) =>
  `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`

export const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY

export const addDays = (day: string, days: number) => toDay(Date.parse(day) + days * DAY)

/** Year, month (1 to 12) and day. */
export function parts(day: string): [number, number, number] {
  return [Number(day.slice(0, 4)), Number(day.slice(5, 7)), Number(day.slice(8, 10))]
}

/** `day` moved by whole months; 31 January + 1 is the end of February. */
export function addMonths(day: string, months: number): string {
  const [year, month, date] = parts(day)
  const total = year * 12 + month - 1 + months
  const [newYear, newMonth] = [Math.floor(total / 12), (total % 12) + 1]
  const lastDate = new Date(Date.UTC(newYear, newMonth, 0)).getUTCDate()
  return `${pad(newYear, 4)}-${pad(newMonth)}-${pad(Math.min(date, lastDate))}`
}

/** Like "28 December 2026". */
export function dayText(day: string): string {
  const [year, month, date] = parts(day)
  return `${date} ${MONTHS[month - 1]} ${year}`
}
