/** Sourced content as the screens get it from /api/content. server/content.ts reads and checks it. */

export const AREAS = {
  movement: 'Movement',
  language: 'Language',
  social: 'Social and emotional',
  cognitive: 'Thinking and learning',
} as const

export type Area = keyof typeof AREAS

/** Who published an item, where, and the day it was read there (YYYY-MM-DD). */
export interface Source {
  name: string
  url: string
  fetched: string
  /** Words the terms of the source require. */
  attribution?: string
  licence?: string
  licenceUrl?: string
  note?: string
}

/** Whole months since birth, both ends included. */
export interface AgeRange {
  start: number
  end: number
}

interface Item {
  id: string
  title: string
  age: AgeRange
  source: Source
  /** The age in the source's own words, shown instead of the range. */
  ageLabel?: string
}

export interface Milestone extends Item {
  area: Area
  description: string
  /** A made-up placeholder; screens must label it as such. */
  sample: boolean
}

export interface Activity extends Item {
  steps: string[]
  area?: Area
  videoUrl?: string
  description: string
  sample: boolean
}

export interface Note extends Item {
  /** Paragraphs (text) and lists (arrays of text), in order. */
  body: (string | string[])[]
}

/** A source that is only linked to. Nothing is fetched from it, so it has no date. */
export interface Link {
  id: string
  name: string
  title: string
  url: string
  reason: string
}

export interface Content {
  milestones: Milestone[]
  activities: Activity[]
  notes: Note[]
  links: Link[]
}

/** How the preview's own fetching of the sources is going. */
export interface FetchStatus {
  /** Shown at the top of the main screens; empty if there is nothing to say. */
  text: string
  running: boolean
}

/** What /api/content answers. */
export interface ContentAnswer extends Content {
  /** Only in the preview, which fetches by itself. */
  fetching?: FetchStatus
}

export const includesAge = (age: AgeRange, months: number) => age.start <= months && months <= age.end
