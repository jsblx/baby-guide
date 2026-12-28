import type { AgeRange, Source } from './content.ts'

/** A milestone's id, and the day it was ticked (YYYY-MM-DD). */
export interface Tick {
  id: string
  tickedOn: string
}

/** A tick whose milestone is no longer in the content, with what was kept of it. */
export interface GoneTick extends Tick {
  title: string | null
  source: Source | null
}

/** What /api/milestones/ticks answers. */
export interface Ticks {
  listed: Tick[]
  gone: GoneTick[]
}

export type AgeState = 'earlier' | 'now' | 'ahead'

/** Where an age range lies for a baby of `months`; null without a birth date to count from. */
export function ageState(age: AgeRange, months: number | null): AgeState | null {
  if (months === null) return null
  if (age.start > months) return 'ahead'
  return age.end < months ? 'earlier' : 'now'
}

/**
 * The HTML id of a milestone on its page. An id may hold any text and an HTML id no spaces. There is
 * no "%" in it, because React Router decodes the address before it looks for the id.
 */
export const milestoneAnchor = (id: string) =>
  `m-${encodeURIComponent(id).replaceAll('~', '%7E').replaceAll('%', '~')}`

export const milestoneLink = (id: string) => `/milestones#${milestoneAnchor(id)}`
