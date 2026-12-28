import type { Age } from './ages.ts'

export const MAX_NAME = 80

/** The one baby profile. Every field is optional; days are YYYY-MM-DD. */
export interface Profile {
  name: string
  birthDate: string | null
  dueDate: string | null
}

/** What /api/profile answers: the age is worked out by the server, for its day. */
export interface ProfileAnswer extends Profile {
  age: Age | null
}
