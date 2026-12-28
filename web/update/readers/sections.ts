import { createHash } from 'node:crypto'
import { splitWords, tidy, UNSEEN, type PageNode } from '../page.ts'
import { ReadError, type FoundActivity, type Months } from './types.ts'

/**
 * Cuts a page up by its headings (`sections`), groups a section into whole blocks (`blocks`) and
 * turns those into the steps of an activity (`steps`). Two rules keep a warning from looking like
 * something to do:
 *
 * - Only sections listed in sources.ts become activities.
 * - A list always stays with the sentence or label that explains it, and nothing in a chosen section
 *   is dropped because of its wording.
 *
 * What does not fit is a ReadError, never a guess; the last good content is then kept.
 *
 * No wording of a source is written down here, or in the readers. What has to be recognised exactly
 * is held as its `fingerprint`.
 */

/** What stands for a source's wording in the code. */
export const fingerprint = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 12)

const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'summary'])
const LISTS = new Set(['ul', 'ol'])
const NOT_IN_P = new Set([...LISTS, 'div', 'section', 'table'])
const LEFT_OUT = new Set([...UNSEEN, 'aside', 'nav', 'figure'])
/** Parts of an HSE article that are not its text. */
const HSE_ASIDES = ['hse-care-card', 'hse-video', 'hse-review-date']
const LABEL = 'hse-do-dont-list__label'

/** Stands where an expander was, so that text before and after it is not taken to belong together. */
export const BREAK = null

export type Piece = PageNode | string | typeof BREAK

export interface Section {
  /** The headings around the section, outermost first, its own last. Empty before the first heading. */
  path: string[]
  /** Its own elements and loose text, without what is under a smaller heading. */
  pieces: Piece[]
  /** The elements left out of it. */
  skipped: PageNode[]
}

const isLeftOut = (node: PageNode) =>
  LEFT_OUT.has(node.tag) || node.classes.some((name) => HSE_ASIDES.some((aside) => name.startsWith(aside)))

const isLabel = (node: PageNode) => node.classes.includes(LABEL)

const partsAPage = (node: PageNode) => HEADINGS.has(node.tag) || node.tag === 'details' || isLabel(node)

/**
 * Whether what is inside counts, not the element itself. Going through a paragraph that has whole
 * blocks in it leaves its own text loose, which `blocks` refuses.
 */
const isWrapper = (node: PageNode) =>
  node.tag === 'div' ||
  node.tag === 'section' ||
  node.find(partsAPage) !== undefined ||
  (node.tag === 'p' && node.find(({ tag }) => NOT_IN_P.has(tag)) !== undefined)

/** Takes what is left out from anywhere inside `node`, and returns it. */
function takeOut(node: PageNode): PageNode[] {
  const taken: PageNode[] = []
  node.children = node.children.flatMap((child): PageNode['children'] => {
    if (typeof child === 'string') return [child]
    if (!isLeftOut(child)) {
      taken.push(...takeOut(child))
      return [child]
    }
    taken.push(child)
    // A space, or the words on both sides would run together.
    return UNSEEN.has(child.tag) ? [] : [' ']
  })
  return taken
}

/**
 * Every section of the article, in page order. Nothing is judged here.
 *
 * In a section whose path `within` accepts, `skipped` also has what is deep inside another element:
 * it is taken out of that, so that its words are not read as part of it.
 */
export function sections(article: PageNode, within: (path: string[]) => boolean = () => false): Section[] {
  const first: Section = { path: [], pieces: [], skipped: [] }
  const found = [first]
  const open: { level: number; title: string; section: Section }[] = [] // the headings around this point

  const current = () => open.at(-1)?.section ?? first
  const add = (piece: Piece) => current().pieces.push(piece)
  const start = (level: number, heading: PageNode, floor: number) => {
    while (open.length > floor && open.at(-1)!.level >= level) open.pop()
    const title = heading.text() || '(no title)'
    const section: Section = { path: [...open.map((entry) => entry.title), title], pieces: [], skipped: [] }
    found.push(section)
    open.push({ level, title, section })
  }
  /** Before `node` is used or dropped: sees to what is left out inside it. */
  const clear = (node: PageNode) => {
    if (within(current().path)) current().skipped.push(...takeOut(node))
  }

  /** `floor`: how many headings are outside the expander we are in. */
  const walk = (node: PageNode, floor: number, done?: PageNode) => {
    for (const child of node.children) {
      if (child === done) continue
      if (typeof child === 'string') {
        if (tidy(child)) add(child)
      } else if (isLeftOut(child)) {
        current().skipped.push(child)
      } else if (isLabel(child)) {
        clear(child)
        add(child)
      } else if (child.tag === 'details') {
        add(BREAK)
        const outside = open.length
        const summary = child.children.find((inner) => typeof inner !== 'string' && inner.tag === 'summary') as
          | PageNode
          | undefined
        if (summary) {
          start(0, summary, outside)
          clear(summary)
        }
        walk(child, outside, summary)
        open.length = outside
        add(BREAK)
      } else if (HEADINGS.has(child.tag)) {
        start(child.tag === 'summary' ? 0 : Number(child.tag[1]), child, floor)
        clear(child)
      } else if (LISTS.has(child.tag)) {
        clear(child)
        add(child)
      } else if (isWrapper(child)) {
        walk(child, floor)
      } else {
        clear(child)
        if (child.text()) add(child)
      }
    }
  }
  walk(article, 0)
  return found
}

export const nameOf = (path: string[]) => path.join(' > ')

export const hasText = (pieces: Piece[]) =>
  pieces.some((piece) => piece !== BREAK && (typeof piece === 'string' ? tidy(piece) : piece.text()))

/** The code of each section around this one, outermost first, then its own. */
export const codesOf = (path: string[], code: (name: string) => string = fingerprint) =>
  path.map((_, index) => code(nameOf(path.slice(0, index + 1))))

/**
 * Whether the sections set aside, `left`, cover this one, itself or with one around it. `codes` and
 * each of `taken`, the chosen sections, are as from `codesOf`.
 *
 * An entry with a chosen section below it sets aside only its own text, or a new section next to the
 * chosen one would never be noticed.
 */
export function isSetAside(codes: string[], left: ReadonlySet<string>, taken: string[][] = []): boolean {
  return (
    left.has(codes.at(-1)!) ||
    codes.slice(0, -1).some((code) => left.has(code) && !taken.some((chosen) => chosen.slice(0, -1).includes(code)))
  )
}

// Blocks -----------------------------------------------------------------------------------------

export interface Block {
  kind: 'text' | 'do' | 'dont' | 'list'
  /** Only for "text". */
  intro: string
  items: string[]
  onlyALink: boolean
}

const quote = (text: string) => JSON.stringify(text)
const withoutSpaces = (text: string) => splitWords(text).join('')

function isOnlyALink(node: PageNode): boolean {
  const links = [...node.walk()].filter(({ tag }) => tag === 'a').map((link) => link.text())
  return links.length > 0 && withoutSpaces(node.text()) === withoutSpaces(links.join(''))
}

/**
 * The pieces of the section called `name` as whole blocks.
 *
 * A paragraph keeps every list that follows it, and one that ends in a colon also the next
 * paragraph. A Do or Don't label has exactly the one list right after it. Anything that does not fit
 * is an error, never a guess.
 */
export function blocks(pieces: Piece[], name: string): Block[] {
  function fail(reason: string): never {
    throw new ReadError(`in the section ${quote(name)}, ${reason}`)
  }

  /** The piece at `index`, if it is an element of this kind and no label. */
  const elementAt = (index: number, isKind: (tag: string) => boolean) => {
    const piece = pieces[index]
    return piece && typeof piece !== 'string' && !isLabel(piece) && isKind(piece.tag) ? piece : undefined
  }
  const listAt = (index: number) => elementAt(index, (tag) => LISTS.has(tag))
  const paragraphAt = (index: number) => elementAt(index, (tag) => tag === 'p')

  const entriesOf = (list: PageNode): string[] =>
    list.children.flatMap((child) => {
      if (typeof child === 'string') {
        if (tidy(child)) fail(`text in a list is not in an entry: ${quote(tidy(child))}`)
        return []
      }
      if (isLeftOut(child)) return []
      if (LISTS.has(child.tag)) return entriesOf(child)
      const words = child.text()
      if (words && child.tag !== 'li') fail(`a list has a <${child.tag}> in it: ${quote(words)}`)
      return words ? [words] : []
    })

  const found: Block[] = []
  const push = (block: Partial<Block> & Pick<Block, 'kind'>) =>
    found.push({ intro: '', items: [], onlyALink: false, ...block })
  let at = 0
  let mayBeBare = true // right under the heading, or right after another list

  while (at < pieces.length) {
    const piece = pieces[at++]!
    if (piece === BREAK) {
      mayBeBare = false
    } else if (typeof piece === 'string') {
      fail(`text is not in a paragraph: ${quote(tidy(piece))}`)
    } else if (isLabel(piece)) {
      const words = piece.text()
      const kind = /^do:?$/i.test(words) ? 'do' : /^(don['’]?t|do not):?$/i.test(words) ? 'dont' : null
      if (!kind) fail(`a label is neither Do nor Don't: ${quote(words)}`)
      const list = listAt(at)
      const items = list ? entriesOf(list) : []
      if (!items.length) fail(`the label ${quote(words)} has no list right after it`)
      at += 1
      push({ kind, items })
      mayBeBare = true
    } else if (LISTS.has(piece.tag)) {
      if (!mayBeBare) fail('a list has nothing before it that says what it is')
      const items = entriesOf(piece)
      if (items.length) push({ kind: 'list', items })
    } else if (piece.tag === 'p') {
      const paragraphs = [piece]
      for (let next; paragraphs.at(-1)!.text().endsWith(':') && (next = paragraphAt(at)); at++) paragraphs.push(next)
      const items: string[] = []
      for (let list; (list = listAt(at)); at++) items.push(...entriesOf(list))
      const intro = paragraphs.map((paragraph) => paragraph.text()).join(' ')
      if (intro.endsWith(':') && !items.length) fail(`nothing follows ${quote(intro)}`)
      push({ kind: 'text', intro, items, onlyALink: !items.length && paragraphs.length === 1 && isOnlyALink(piece) })
      mayBeBare = false
    } else {
      fail(`there is a <${piece.tag}>, which cannot be read: ${quote(piece.text().slice(0, 80))}`)
    }
  }
  return found
}

/** An introduction and its list as one text. */
export const sentence = ({ intro, items }: Block) =>
  // "; " between entries, unless they are full sentences.
  items.reduce((text, item, index) => text + (index && !/[.!?]$/.test(text) ? '; ' : ' ') + item, intro)

export const steps = (found: Block[]): string[] =>
  found.flatMap((block) => {
    if (block.kind === 'dont') return block.items.map((item) => `Don't: ${item}`)
    if (block.kind !== 'text') return block.items
    return block.onlyALink ? [] : [sentence(block)]
  })

/** The address of the first link that is labelled a video. */
function videoIn(pieces: Piece[], base: string): string | undefined {
  for (const piece of pieces) {
    if (piece === BREAK || typeof piece === 'string') continue
    for (const link of [piece, ...piece.walk()]) {
      if (link.tag !== 'a' || !link.text().toLowerCase().endsWith('(video)')) continue
      const href = link.attrs.href ?? ''
      const address = URL.parse(href, base)
      if (!address) throw new ReadError(`the link to a video is malformed: ${quote(href)}`)
      if (['http:', 'https:'].includes(address.protocol)) return address.href
    }
  }
  return undefined
}

/** The section as one activity, titled with its own heading as read from the page. */
export function activityOf({ path, pieces }: Section, [from, to]: Months, url: string): FoundActivity {
  const found = steps(blocks(pieces, nameOf(path)))
  if (!found.length) throw new ReadError(`the section ${quote(nameOf(path))} has no text to use`)
  const video = videoIn(pieces, url)
  return { title: path.at(-1)!, age_months: { from, to }, steps: found, ...(video && { video_url: video }) }
}
