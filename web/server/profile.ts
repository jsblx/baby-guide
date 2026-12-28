import type { DatabaseSync } from 'node:sqlite'
import { currentAge } from '../shared/ages.ts'
import { isDay } from '../shared/dates.ts'
import { MAX_NAME, type Profile, type ProfileAnswer } from '../shared/profile.ts'

/** The one baby profile, in the table that the earlier Python app used too. */

export function hasProfile(db: DatabaseSync): boolean {
  return db.prepare('SELECT 1 FROM profile').get() !== undefined
}

export function loadProfile(db: DatabaseSync): Profile {
  const row = db.prepare('SELECT name, birth_date, due_date FROM profile WHERE id = 1').get() as
    | { name: string; birth_date: string | null; due_date: string | null }
    | undefined
  return { name: row?.name ?? '', birthDate: row?.birth_date || null, dueDate: row?.due_date || null }
}

export function saveProfile(db: DatabaseSync, { name, birthDate, dueDate }: Profile) {
  db.prepare('INSERT OR REPLACE INTO profile (id, name, birth_date, due_date) VALUES (1, ?, ?, ?)').run(
    name,
    birthDate,
    dueDate,
  )
}

export const withAge = (profile: Profile, today: string): ProfileAnswer => ({
  ...profile,
  age: currentAge(profile.birthDate, profile.dueDate, today),
})

/** The profile that was sent, or what is wrong with it. */
export function readProfile(sent: unknown, today: string): { profile: Profile } | { errors: string[] } {
  const body = (typeof sent === 'object' && sent !== null ? sent : {}) as Record<string, unknown>
  const [name, birthDate, dueDate] = [body.name, body.birthDate, body.dueDate].map((value) =>
    value === null ? '' : typeof value === 'string' ? value.trim() : undefined,
  )
  // A request without all fields must not wipe the saved profile.
  if (name === undefined || birthDate === undefined || dueDate === undefined) {
    return { errors: ['The form arrived incomplete. Please try again.'] }
  }
  const errors: string[] = []
  if ([...name].length > MAX_NAME) errors.push(`Use a name of at most ${MAX_NAME} characters.`)
  for (const [day, label] of [
    [birthDate, 'birth date'],
    [dueDate, 'due date'],
  ] as const) {
    if (day && !isDay(day)) errors.push(`Enter the ${label} as a real date (YYYY-MM-DD).`)
  }
  if (isDay(birthDate) && birthDate > today) {
    errors.push('A birth date cannot be in the future. Use the due date field.')
  }
  return errors.length ? { errors } : { profile: { name, birthDate: birthDate || null, dueDate: dueDate || null } }
}
