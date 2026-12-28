import { AREAS, type Area } from '../../shared/content.ts'
import { parsePage, splitWords } from '../page.ts'
import { ADVICE, milestonesIn, numbersAsHash, plain, type Wording } from './milestones.ts'
import {
  activityOf, blocks, codesOf, fingerprint, hasText, isSetAside, nameOf, sections, type Section,
} from './sections.ts'
import { ReadError, reading, type FoundMilestone, type Months, type NewSection, type CodePick, type Reading } from './types.ts'

/** The pages of the HSE (Ireland). */

/** A page with a section for each age and, right below it, one for each area. */
export interface HseMilestones extends Wording {
  kind: 'hse-milestones'
  url: string
  /** The ages (months) that must have all four areas. */
  expect: number[]
  /** The fingerprint of each form of an age's heading, its number written as "#": the months in its unit. */
  ageHeadings: Record<string, number>
  /** The fingerprint of each area heading: its area. */
  areas: Record<string, Area>
  /** Sections looked at and not used, named from below the age. */
  leave?: CodePick[]
  /** Fingerprints of the first four words of a paragraph that only points to another page. */
  pointers?: string[]
}

/** A page whose sections are things a parent can do. */
export interface HseActivities {
  kind: 'hse-activities'
  url: string
  /** The months the page is for. */
  ages: Months
  area: Area
  /** The sections to use. Each must be there exactly once. */
  take: CodePick[]
  /**
   * Sections looked at and not used, with everything below them; if a section below one is taken,
   * only the text of the entry itself.
   */
  leave?: CodePick[]
}

const asEntry = (path: string[], code: string): NewSection => ({ name: nameOf(path), entry: `"${code}"` })
const codeSet = (picks: CodePick[] = []) => new Set(picks.map(({ code }) => code))

function articleSections(text: string): Section[] {
  const article = parsePage(text).find((node) => node.classes.includes('hse-page-content'))
  if (!article) throw new ReadError('the article text was not found')
  return sections(article)
}

/** The months an age's heading stands for, or null if it is not one. */
function ageOf(heading: string, ageHeadings: Record<string, number>): number | null {
  const unit = ageHeadings[fingerprint(numbersAsHash(heading))]
  const numbers = heading.match(/\d+/g) ?? []
  return unit && numbers.length === 1 ? Number(numbers[0]) * unit : null
}

export function readHseMilestones(page: HseMilestones, text: string): Reading {
  const { expect, ageHeadings, areas, leave, pointers = [] } = page
  const left = codeSet(leave)
  const found: FoundMilestone[] = []
  const unlisted: NewSection[] = []
  let ended = false // medical advice was reached: nothing more at this age

  for (const { path, pieces } of articleSections(text)) {
    const [heading, below] = path
    if (heading === undefined) continue
    const age = ageOf(heading, ageHeadings)
    if (path.length === 1) ended = false
    if (age !== null && path.length === 1) continue // Only introduces what is below it.
    const area = age !== null && path.length === 2 ? areas[fingerprint(below!)] : undefined
    if (age === null || !area) {
      const codes = codesOf(age === null ? path : path.slice(1))
      if (hasText(pieces) && !isSetAside(codes, left)) unlisted.push(asEntry(path, codes.at(-1)!))
      continue
    }
    if (ended) continue
    const name = nameOf(path)
    for (const block of blocks(pieces, name)) {
      if (ADVICE.test(block.intro)) {
        ended = true
        break
      }
      if (block.kind === 'text' && !block.items.length) {
        const opening = splitWords(plain(block.intro)).slice(0, 4).join(' ')
        if (block.onlyALink || pointers.includes(fingerprint(opening))) continue
      }
      const milestones = milestonesIn(block, { name, by: age, area, label: `${heading}.` }, page)
      found.push(...milestones.map((milestone) => ({ ...milestone, age_label: heading })))
    }
  }

  const missing = expect.flatMap((age) =>
    Object.keys(AREAS)
      .filter((area) => !found.some((milestone) => milestone.by === age && milestone.area === area))
      .map((area) => `${area} at ${age} months`),
  )
  if (missing.length) throw new ReadError(`milestones are missing: ${missing.slice(0, 6).join(', ')}`, unlisted)
  return reading({ milestones: found, unlisted })
}

export function readHseActivities({ url, ages, area, take, leave }: HseActivities, text: string): Reading {
  const chosen = new Map(take.map((pick) => [pick.code, pick]))
  const left = codeSet(leave)
  const found = articleSections(text)
    .filter(({ path }) => path.length)
    .map((section) => {
      const codes = codesOf(section.path)
      return { section, codes, own: codes.at(-1)! }
    })
  const taken = found.filter(({ own }) => chosen.has(own))

  const unused = (isCovered: (codes: string[], own: string) => boolean) =>
    found
      .filter(({ section, codes, own }) => !chosen.has(own) && hasText(section.pieces) && !isCovered(codes, own))
      .map(({ section, own }) => asEntry(section.path, own))

  for (const { label, code } of take) {
    const count = taken.filter(({ own }) => own === code).length
    if (count === 1) continue
    const problem = count ? 'is there more than once' : 'is missing'
    // With a chosen section gone, what is around it may hide its new name.
    throw new ReadError(`the section "${label}" (${code}) ${problem}`, unused((_, own) => left.has(own)))
  }
  const takenCodes = taken.map(({ codes }) => codes)
  return reading({
    activities: taken.map(({ section, own }) => ({ ...activityOf(section, chosen.get(own)!.ages ?? ages, url), area })),
    unlisted: unused((codes) => isSetAside(codes, left, takenCodes)),
  })
}
