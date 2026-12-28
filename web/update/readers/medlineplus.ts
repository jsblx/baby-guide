import { parsePage, tidy } from '../page.ts'
import { ReadError, reading, type FoundNote, type Months, type Reading } from './types.ts'

/**
 * The summary of a MedlinePlus health topic, which is in the public domain. Only that summary is
 * read: the rest of a page may be someone's copyright. It is kept whole, as a note to read.
 */
export interface MedlineSummary {
  kind: 'medlineplus'
  url: string
  ages: Months
}

const PARAGRAPHS = ['p', 'h2', 'h3', 'h4']

export function readMedlineSummary({ ages: [from, to] }: MedlineSummary, text: string): Reading {
  const page = parsePage(text)
  const summary = page.find(({ attrs }) => attrs.id === 'topic-summary')
  const title = page.find(({ tag }) => tag === 'h1')?.text()
  if (!summary || title === undefined) throw new ReadError('the topic summary was not found')
  const body: FoundNote['body'] = []
  for (const child of summary.children) {
    if (typeof child === 'string') {
      if (tidy(child)) throw new ReadError(`text in the summary is not in a paragraph: ${JSON.stringify(tidy(child))}`)
    } else if (child.tag === 'ul') {
      const entries = [...child.walk()].filter(({ tag }) => tag === 'li').map((node) => node.text()).filter(Boolean)
      if (entries.length) body.push(entries)
    } else if (PARAGRAPHS.includes(child.tag)) {
      const words = child.text()
      if (words) body.push(words)
    } else {
      throw new ReadError(`there is a <${child.tag}> in the summary, which cannot be read`)
    }
  }
  if (!body.length) throw new ReadError('the topic summary is empty')
  return reading({ notes: [{ title, age_months: { from, to }, body }] })
}
