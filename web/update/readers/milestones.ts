import type { Area } from '../../shared/content.ts'
import { splitWords } from '../page.ts'
import { fingerprint, sentence, type Block } from './sections.ts'
import { ReadError, type FoundMilestone } from './types.ts'

/** Tells milestones from anything else that may be under their headings, such as a warning sign. */

// Guards in case a warning-sign list loses the heading that marks it.
export const ADVICE = /\b(contact|talk to|speak to|see) (your|a) (gp|doctor|public health)|\bif you notice\b/i
const WARNING_SIGN = /^(does not|doesn['’]t|cannot|can['’]t|loses)\b/i

// What introduces milestones. Anything else is not guessed at: a page's other ways of saying it are
// listed in sources.ts, as fingerprints.
const CHILD = 'your? (?:baby|child|toddler)'
const INTRO = new RegExp(`^(?:${CHILD}|they)(?: (?:may|can|might|will)(?: also)?(?: be able to)?)?\\s*:$`, 'i')
const SENTENCE =
  /^(?<subject>.{1,60}?)(?: (?:may|can|might|will)\b(?!['’]| not\b)|['’]ll\b(?! not\b)| develop\b)/i
const SUBJECT = new RegExp(`^(?:${CHILD}|they)$`, 'i')

/** Fingerprints of wording that a page has besides the usual one. */
export interface Wording {
  /** Whole introductions or sentences. */
  intros?: string[]
  /** What else a sentence about a milestone may open with, instead of the child. */
  subjects?: string[]
  /** Words that may come before an introduction or a sentence, with each number written as "#". */
  openings?: string[]
}

export const numbersAsHash = (text: string) => text.replace(/\d+/g, '#')

/** One spelling for what differs only in case, apostrophe or who the child is. */
export const plain = (words: string) =>
  words.toLowerCase().replaceAll('’', "'").replace(new RegExp(`\\b${CHILD}\\b`, 'g'), 'your baby')

/** `words` without the listed opening they start with, if they do. */
function withoutOpening(words: string, openings: string[]): string {
  const parts = splitWords(words)
  for (let length = parts.length - 1; length > 0; length--) {
    const opening = numbersAsHash(plain(parts.slice(0, length).join(' ')))
    if (openings.includes(fingerprint(opening))) return parts.slice(length).join(' ')
  }
  return words
}

/** Whether this block is known to be about milestones. */
export function isAboutMilestones(block: Block, { intros = [], subjects = [], openings = [] }: Wording = {}): boolean {
  if (block.kind !== 'text') return block.kind === 'list'
  if (intros.includes(fingerprint(plain(block.intro)))) return true
  const words = withoutOpening(block.intro, openings)
  if (block.items.length) return INTRO.test(words)
  const subject = SENTENCE.exec(words)?.groups?.subject
  return subject !== undefined && (SUBJECT.test(subject) || subjects.includes(fingerprint(plain(subject))))
}

function capitalised(words: string): string {
  const [first = '', ...rest] = words
  return first.toUpperCase() + rest.join('')
}

interface Place {
  name: string
  by: number
  area: Area
  /** Goes before the introduction in the description. */
  label?: string
}

/** The milestones in one block, or an error if it may be something else. */
export function milestonesIn(block: Block, { name, by, area, label = '' }: Place, wording?: Wording): FoundMilestone[] {
  const entries = block.items.length ? block.items : [block.intro]
  const where = `in ${JSON.stringify(name)}`
  for (const words of entries) {
    if (WARNING_SIGN.test(words) || ADVICE.test(words)) {
      throw new ReadError(`${where}, a warning sign is where milestones should be: ${JSON.stringify(words)}`)
    }
  }
  if (!isAboutMilestones(block, wording)) {
    const code = fingerprint(plain(block.intro))
    const advice = block.kind === 'text' ? `. If it is, add "${code}" to intros in web/update/sources.ts` : ''
    throw new ReadError(`${where}, this is not known to be about milestones: ${JSON.stringify(sentence(block))}${advice}`)
  }
  const lead = block.items.length ? block.intro : ''
  const description = [label, lead].filter(Boolean).join(' ')
  return entries.map((words) => ({ by, area, title: capitalised(words), description }))
}
