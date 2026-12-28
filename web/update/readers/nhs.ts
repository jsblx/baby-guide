import type { Area } from '../../shared/content.ts'
import { parsePage, tidy, type PageNode } from '../page.ts'
import { blocks, codesOf, hasText, isSetAside, nameOf, sections, steps, type Block, type Section } from './sections.ts'
import { ReadError, reading, type FoundActivity, type NhsPick, type Reading } from './types.ts'

/** A page of the NHS website: things to do, under headings, and videos. */
export interface NhsPage {
  kind: 'nhs'
  url: string
  /**
   * The sections and videos to use. Each must be there exactly once. A section's text is kept as the
   * page has it: each paragraph and each list entry is a step of its own, in page order.
   */
  take: NhsPick[]
  /** Looked at and not used, with everything below. */
  leave?: NhsPick[]
  area?: Area
  /** Starts each title with the page's own heading. */
  titled?: boolean
}

const VIDEO = 'app-brightcove-video'
const VIDEO_DATE = 'app-brightcove-video--date'

/** A heading with straight quotes, simple dashes and single spaces. */
const plainHeading = (heading: string) =>
  tidy(
    heading
      .replace(/[\u2018\u2019\u201b\u2032]/g, "'")
      .replace(/[\u201c\u201d\u201f\u2033]/g, '"')
      .replace(/[\u2010-\u2015\u2212]/g, '-'),
  )

/** What a section or video is matched by. A heading alone can never stand in for a video. */
const codeOf = (heading: string, video = false) =>
  `${video ? 'video' : 'section'}: ${plainHeading(heading).toLowerCase()}`
export const nhsCode = ({ heading, video }: NhsPick) => codeOf(heading, video)

/** Takes the video boxes out of `node`, and returns them. */
function takeVideos(node: PageNode): PageNode[] {
  const taken: PageNode[] = []
  node.children = node.children.filter((child) => {
    if (typeof child === 'string') return true
    if (child.classes.includes(VIDEO)) {
      taken.push(child)
      return false
    }
    taken.push(...takeVideos(child))
    return true
  })
  return taken
}

interface Found {
  path: string[]
  codes: string[]
  /** A section to read, or else the words of a video. */
  section?: Section
  words: string[]
}

function readVideo(box: PageNode): Found {
  const title = box.find(({ tag }) => tag === 'h2')?.text()
  if (title === undefined) throw new ReadError('a video has no heading')
  const words = [...box.walk()]
    .filter((node) => node.tag === 'p' && !node.parent?.classes.includes(VIDEO_DATE))
    .map((node) => node.text())
    .filter(Boolean)
  return { path: [title], codes: [codeOf(title, true)], words }
}

/** Each paragraph and list entry as it is, not joined into sentences. */
const verbatim = (found: Block[]) =>
  found.flatMap((block) => {
    if (block.kind === 'do' || block.kind === 'dont') return steps([block])
    return block.intro && !block.onlyALink ? [block.intro, ...block.items] : block.items
  })

/** The heading that says the age, or else that the page says none. */
function ageWords(path: string[], { ages, says }: NhsPick): string {
  if (says === undefined) return `For ${ages![1] <= 12 ? 'babies' : 'toddlers'} (the page gives no age in months)`
  const heading = path.at(-1 - says)
  if (heading === undefined) {
    throw new ReadError(`the section ${JSON.stringify(nameOf(path))} is no longer under the heading with its age`)
  }
  return /\(([^()]*\d[^()]*)\)$/.exec(heading)?.[1] ?? heading // "... (6 to 30 months)"
}

export function readNhs({ url, take, leave = [], area, titled }: NhsPage, text: string): Reading {
  const page = parsePage(text)
  const article = page.find(({ tag }) => tag === 'article')
  const heading = page.find(({ tag }) => tag === 'h1')?.text()
  if (!article || heading === undefined) throw new ReadError('the article text was not found')

  const videos = takeVideos(article).map(readVideo)
  const found: Found[] = sections(article)
    .filter(({ path }) => path.length)
    .map((section) => ({ path: section.path, codes: codesOf(section.path, codeOf), section, words: [] }))
  found.push(...videos)

  const chosen = new Map(take.map((pick) => [nhsCode(pick), pick]))
  const left = new Set(leave.map(nhsCode))
  const ownCode = ({ codes }: Found) => codes.at(-1)!
  const taken = found.filter((entry) => chosen.has(ownCode(entry)))

  const unused = (isCovered: (codes: string[]) => boolean) =>
    found
      .filter(({ section }) => !section || hasText(section.pieces))
      .filter((entry) => !chosen.has(ownCode(entry)) && !isCovered(entry.codes))
      .map(({ path, section }) => {
        const name = nameOf(path)
        return { name, entry: `{ heading: ${JSON.stringify(plainHeading(name))}${section ? '' : ', video: true'} }` }
      })

  for (const pick of take) {
    const count = taken.filter((entry) => ownCode(entry) === nhsCode(pick)).length
    if (count === 1) continue
    throw new ReadError(
      `the ${pick.video ? 'video' : 'section'} ${JSON.stringify(pick.heading)} ` +
        (count ? 'is there more than once' : 'is missing'),
      unused((codes) => left.has(codes.at(-1)!)),
    )
  }

  const activities = taken.map((entry): FoundActivity => {
    const { path, section } = entry
    const pick = chosen.get(ownCode(entry))!
    if (!pick.ages) throw new ReadError(`${JSON.stringify(pick.heading)} has no ages in web/update/sources.ts`)
    const words = section ? verbatim(blocks(section.pieces, nameOf(path))) : entry.words
    if (!words.length) throw new ReadError(`the section ${JSON.stringify(nameOf(path))} has no text to use`)
    const title = path.at(-1)!
    return {
      title: titled ? `${heading}: ${title}` : title,
      age_months: { from: pick.ages[0], to: pick.ages[1] },
      age_label: ageWords(path, pick),
      steps: words,
      ...(!titled && { description: [heading, ...path.slice(0, -1)].join(' · ') }),
      ...(!section && { video_url: url }), // the page it is on: no video is copied
      ...(area && { area }),
    }
  })
  const takenCodes = taken.map(({ codes }) => codes)
  return reading({ activities, unlisted: unused((codes) => isSetAside(codes, left, takenCodes)) })
}
