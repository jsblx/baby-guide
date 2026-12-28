import { AREAS, type Area } from '../../shared/content.ts'
import { parsePage, UNSEEN, type PageNode } from '../page.ts'
import { ADVICE, isAboutMilestones, milestonesIn, numbersAsHash } from './milestones.ts'
import { activityOf, blocks, codesOf, hasText, isSetAside, nameOf, sections, steps, type Section } from './sections.ts'
import { ReadError, reading, type FoundMilestone, type CodePick, type Reading } from './types.ts'

/**
 * One "Milestones by N" page of CDC (United States): four milestone lists and a list of tips.
 *
 * Written without sight of the real pages: CDC refused automated access. So sources.ts does not list
 * CDC; check this against its pages before that changes. A section is named here without the page's
 * title, each heading in the form `shape` gives, so that one entry serves every age.
 */
export interface CdcChecklist {
  kind: 'cdc'
  url: string
  /** The months of the page, and until when its tips are for. */
  age: number
  until: number
  /** The names the tips section may have. */
  tips: CodePick[]
  /** Sections looked at and not used, with everything below them. */
  leave?: CodePick[]
}

/** A heading without its numbers, case and punctuation. */
export const shape = (heading: string) => (numbersAsHash(heading.toLowerCase()).match(/[a-z]+|#/g) ?? []).join(' ')

const CLUES: [Area, string[]][] = [
  ['social', ['social']],
  ['language', ['communication', 'language']],
  ['cognitive', ['cognitive', 'problem-solving']],
  ['movement', ['motor', 'movement', 'physical']],
]

function areaOf(heading: string): Area | undefined {
  const words = heading.toLowerCase()
  if (!words.includes('milestones')) return undefined
  return CLUES.find(([, clues]) => clues.some((clue) => words.includes(clue)))?.[0]
}

const isUnderMilestones = (path: string[]) => path.some((heading) => areaOf(heading))

/** What to tell about an element that was left out, or "" if it held nothing. */
function wordsOf(node: PageNode): string {
  if (UNSEEN.has(node.tag) && node.tag !== 'noscript') return ''
  const words = node.text()
  const inside = [...node.walk()]
  const pictures = [node, ...inside].flatMap(({ tag, attrs }) => (tag === 'img' && attrs.alt ? [attrs.alt] : []))
  if (pictures.length) return `${words} (picture: ${pictures.join('; ')})`.trim()
  return words || (inside.length ? `(a <${node.tag}> with no text)` : '')
}

/**
 * The milestones of one section, from every block in it. A block that is not known to be about
 * milestones goes to `unread`; so does everything from medical advice on.
 */
function readSection({ path, pieces }: Section, area: Area, by: number) {
  const name = nameOf(path)
  const milestones: FoundMilestone[] = []
  const unread: string[] = []
  let ended = false
  let follows = true // a list with no words of its own goes with what is before it
  for (const block of blocks(pieces, name)) {
    ended ||= ADVICE.test(block.intro)
    follows = !ended && !block.onlyALink && isAboutMilestones(block) && (block.kind !== 'list' || follows)
    if (follows) milestones.push(...milestonesIn(block, { name, by, area }))
    else unread.push(steps([block]).join('; ') || block.intro)
  }
  if (!milestones.length) {
    const what = unread[0] === undefined ? '' : `: ${JSON.stringify(unread[0])}`
    throw new ReadError(`in ${JSON.stringify(name)}, nothing is known to be about milestones${what}`)
  }
  return { milestones, unread }
}

export function readCdc({ url, age, until, tips, leave = [] }: CdcChecklist, text: string): Reading {
  const page = parsePage(text)
  const main = page.find(({ tag }) => tag === 'main') ?? page
  const pageTitles = [...main.walk()].filter(({ tag }) => tag === 'h1').map((node) => node.text())
  const tipCodes = tips.map(({ code }) => code)
  const left = new Set(leave.map(({ code }) => code))
  const { milestones, activities, unlisted, leftOut } = reading({})
  const areas: Area[] = []

  for (const section of sections(main, isUnderMilestones)) {
    const { path, pieces, skipped } = section
    const [first] = path
    const titled = first !== undefined && pageTitles.includes(first)
    if (first === undefined || (titled && path.length === 1)) continue // Only introduces what is below it.
    const name = nameOf(path)
    const below = titled ? path.slice(1) : path
    const codes = codesOf(below.map(shape))
    const own = codes.at(-1)!
    const area = areaOf(path.at(-1)!)
    const say = (words: string[]) => leftOut.push(...words.map((text) => ({ section: name, text })))
    if (area) {
      if (areas.includes(area)) throw new ReadError(`there is more than one section of ${area} milestones`)
      areas.push(area)
      const found = readSection(section, area, age)
      milestones.push(...found.milestones)
      say(found.unread)
    } else if (below.length === 1 && tipCodes.includes(own)) {
      activities.push(activityOf(section, [age, until], url))
    } else if (hasText(pieces) && !isSetAside(codes, left)) {
      unlisted.push({ name, entry: `"${own}"` })
    }
    // A milestone section is read even if it is listed in `leave`.
    if (isUnderMilestones(path) && (area || !isSetAside(codes, left))) say(skipped.map(wordsOf).filter(Boolean))
  }

  const missing = Object.keys(AREAS).filter((area) => !milestones.some((milestone) => milestone.area === area))
  if (missing.length) throw new ReadError(`no ${missing.join(', ')} milestones found`, unlisted)
  if (activities.length !== 1) {
    throw new ReadError(`found ${activities.length} sections of tips and activities, expected one`, unlisted)
  }
  return reading({ milestones, activities, unlisted, leftOut })
}
