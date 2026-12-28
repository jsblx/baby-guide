import type { AgeRange, Area } from '../../shared/content.ts'

/** What a reader finds on a page, in the words of the content files (server/content.ts). */

export type Months = [from: number, to: number]

export interface FoundMilestone {
  /** The age in months by which it is expected. run.ts turns that into a range. */
  by: number
  area: Area
  title: string
  description: string
  age_label?: string
}

export interface FoundActivity {
  title: string
  age_months: { from: AgeRange['start']; to: AgeRange['end'] }
  age_label?: string
  steps: string[]
  description?: string
  video_url?: string
  area?: Area
}

export interface FoundNote {
  title: string
  age_months: { from: number; to: number }
  /** Paragraphs, and lists of entries. */
  body: (string | string[])[]
}

/**
 * A section, or a video, that nobody has chosen or set aside. A section is named by its headings,
 * outermost first, joined with " > ".
 */
export interface NewSection {
  name: string
  /** What to write in sources.ts to list it. */
  entry: string
}

export interface Reading {
  milestones: FoundMilestone[]
  activities: FoundActivity[]
  notes: FoundNote[]
  unlisted: NewSection[]
  /** What could not be used although it is where milestones are. */
  leftOut: { section: string; text: string }[]
}

export const reading = (found: Partial<Reading>): Reading => ({
  milestones: [],
  activities: [],
  notes: [],
  unlisted: [],
  leftOut: [],
  ...found,
})

/** A page does not have what is expected of it. */
export class ReadError extends Error {
  readonly unlisted: NewSection[]

  constructor(message: string, unlisted: NewSection[] = []) {
    super(message)
    this.unlisted = unlisted
  }
}

/** A section chosen or set aside in sources.ts, without a word of the source. */
export interface CodePick {
  /** Our own words for it. */
  label: string
  /** The fingerprint of its name. */
  code: string
  /** If not the page's. */
  ages?: Months
}

/** A section or video of the NHS, whose licence allows naming it by its heading. */
export interface NhsPick {
  /** As on the page, after the headings around it, joined with " > ". */
  heading: string
  /** Needed for one that is chosen. */
  ages?: Months
  /**
   * How many headings up from its own the page says the age: 0 is its own, 1 the one above.
   * Without it, the page gives no age, and `ages` is our choice.
   */
  says?: number
  video?: boolean
}
