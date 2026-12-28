import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import {
  AREAS,
  type Activity,
  type AgeRange,
  type Area,
  type Content,
  type Link,
  type Milestone,
  type Note,
  type Source,
} from '../shared/content.ts'
import { isDay } from '../shared/dates.ts'

/**
 * Reads the content files. The format is that of the earlier Python app, so what its updater fetched
 * into the data folder's content/ is read as it is.
 *
 * Every *.json file in web/content/ is loaded when the server starts, as is every one in the data
 * folder's content/. Add a new file rather than growing another one. Every list is optional:
 *
 *     {
 *       "format": 1,
 *       "milestones": [
 *         {
 *           "id": "unique-and-never-changed",
 *           "title": "Short title",
 *           "area": "movement",
 *           "age_months": {"from": 2, "to": 4},
 *           "description": "Optional longer text",
 *           "sample": false,
 *           "source": {"name": "Who published it", "url": "https://example.org/page", "fetched": "2026-12-28"}
 *         }
 *       ],
 *       "activities": [
 *         {
 *           "id": "another-unique-id",
 *           "title": "Short title",
 *           "age_months": {"from": 2, "to": 4},
 *           "steps": ["First step", "Second step"],
 *           "area": "movement",
 *           "video_url": "https://example.org/video",
 *           "source": {"name": "...", "url": "https://...", "fetched": "2026-12-28"}
 *         }
 *       ],
 *       "notes": [
 *         {
 *           "id": "another-unique-id",
 *           "title": "Short title",
 *           "age_months": {"from": 0, "to": 12},
 *           "body": ["A paragraph.", ["A list entry", "Another one"]],
 *           "source": {"name": "...", "url": "https://...", "fetched": "2026-12-28"}
 *         }
 *       ],
 *       "links": [
 *         {"id": "another-unique-id", "name": "Who publishes it", "title": "What is there",
 *          "url": "https://example.org/page", "reason": "Why nothing is copied from it"}
 *       ]
 *     }
 *
 * - age_months: whole months since birth, both ends included. 2 to 4 runs from the day the baby
 *   turns 2 months to the day before turning 5 months.
 * - area: a key of AREAS. Required for a milestone, optional for an activity.
 * - source: required on every item. "fetched" is the day the item was read from "url". It may also
 *   have attribution (words the terms require), licence (a sentence), licence_url and note.
 * - age_label: optional on a milestone, activity or note: the age in the source's own words.
 * - description and sample: optional on a milestone or activity. sample marks a made-up placeholder.
 * - links: only linked to. Nothing is fetched from them, so they have no date.
 * - id: unique over all files. Screens may store it, so never change or reuse one.
 *
 * A file that breaks these rules stops the server at the start, naming the file and item.
 */

export const contentDir = path.resolve(import.meta.dirname, '../content')
export const FORMAT_VERSION = 1

export class ContentError extends Error {}

type Raw = Record<string, unknown>

function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw new ContentError(message)
}

function keys(value: unknown, required: string[], optional: string[] = []): Raw {
  ensure(typeof value === 'object' && value !== null && !Array.isArray(value), 'expected an object')
  const missing = required.filter((key) => !Object.hasOwn(value, key)).sort()
  ensure(!missing.length, `missing ${missing.join(', ')}`)
  const unknown = Object.keys(value).filter((key) => !required.includes(key) && !optional.includes(key)).sort()
  ensure(!unknown.length, `unknown ${unknown.join(', ')}`)
  return value as Raw
}

function text(value: unknown, field: string): string {
  ensure(typeof value === 'string' && value.trim(), `${field} must be text`)
  return value
}

function url(value: unknown, field: string): string {
  const address = text(value, field)
  // The pattern as well: URL also takes "https:example.org".
  ensure(/^https?:\/\/[^/?#]/i.test(address) && URL.canParse(address), `${field} must be an http or https address`)
  return address
}

function list(value: unknown, message: string): unknown[] {
  ensure(Array.isArray(value) && value.length, message)
  return value
}

function ageRange(value: unknown): AgeRange {
  const { from, to } = keys(value, ['from', 'to'])
  ensure(
    Number.isInteger(from) && Number.isInteger(to) && 0 <= (from as number) && (from as number) <= (to as number),
    'age_months needs whole numbers with 0 <= from <= to',
  )
  return { start: from as number, end: to as number }
}

function source(value: unknown): Source {
  const raw = keys(value, ['name', 'url', 'fetched'], ['attribution', 'licence', 'licence_url', 'note'])
  const fetched = text(raw.fetched, 'fetched')
  ensure(isDay(fetched), 'fetched must be a real date, YYYY-MM-DD')
  return {
    name: text(raw.name, 'source name'),
    url: url(raw.url, 'source url'),
    fetched,
    ...('attribution' in raw && { attribution: text(raw.attribution, 'attribution') }),
    ...('licence' in raw && { licence: text(raw.licence, 'licence') }),
    ...('licence_url' in raw && { licenceUrl: url(raw.licence_url, 'licence_url') }),
    ...('note' in raw && { note: text(raw.note, 'note') }),
  }
}

function area(value: unknown): Area {
  ensure(typeof value === 'string' && Object.hasOwn(AREAS, value), `area must be one of ${Object.keys(AREAS).join(', ')}`)
  return value as Area
}

const item = (raw: Raw) => ({
  id: text(raw.id, 'id'),
  title: text(raw.title, 'title'),
  age: ageRange(raw.age_months),
  source: source(raw.source),
  ...('age_label' in raw && { ageLabel: text(raw.age_label, 'age_label') }),
})

function described(raw: Raw) {
  const { sample = false, description = '' } = raw
  ensure(typeof sample === 'boolean', 'sample must be true or false')
  ensure(typeof description === 'string', 'description must be text')
  return { sample, description }
}

function milestone(value: unknown): Milestone {
  const raw = keys(value, ['id', 'title', 'area', 'age_months', 'source'], ['description', 'sample', 'age_label'])
  return { ...item(raw), ...described(raw), area: area(raw.area) }
}

function activity(value: unknown): Activity {
  const raw = keys(
    value,
    ['id', 'title', 'age_months', 'steps', 'source'],
    ['area', 'video_url', 'description', 'sample', 'age_label'],
  )
  return {
    ...item(raw),
    ...described(raw),
    steps: list(raw.steps, 'steps must be a non-empty list').map((step) => text(step, 'each step')),
    ...('area' in raw && { area: area(raw.area) }),
    ...('video_url' in raw && { videoUrl: url(raw.video_url, 'video_url') }),
  }
}

function note(value: unknown): Note {
  const raw = keys(value, ['id', 'title', 'age_months', 'body', 'source'], ['age_label'])
  const body = list(raw.body, 'body must be a non-empty list').map((part) =>
    Array.isArray(part)
      ? list(part, 'a list in body must not be empty').map((entry) => text(entry, 'each list entry'))
      : text(part, 'each paragraph'),
  )
  return { ...item(raw), body }
}

function link(value: unknown): Link {
  const raw = keys(value, ['id', 'name', 'title', 'url', 'reason'])
  return {
    id: text(raw.id, 'id'),
    name: text(raw.name, 'name'),
    title: text(raw.title, 'title'),
    url: url(raw.url, 'url'),
    reason: text(raw.reason, 'reason'),
  }
}

const jsonFiles = (folder: string) =>
  existsSync(folder)
    ? readdirSync(folder)
        .filter((name) => name.endsWith('.json'))
        .sort()
        .map((name) => path.join(folder, name))
    : []

const byAge = (a: Milestone | Activity | Note, b: Milestone | Activity | Note) =>
  a.age.start - b.age.start || a.age.end - b.age.end || (a.id < b.id ? -1 : 1)

/** Reads and checks every content file of these folders. Items come youngest age first. */
export function loadContent(...folders: string[]): Content {
  const content: Content = { milestones: [], activities: [], notes: [], links: [] }
  const seen = new Map<string, string>()

  for (const file of folders.flatMap(jsonFiles)) {
    const name = path.basename(file)
    let where = name
    try {
      const decoded = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(file))
      const data = keys(JSON.parse(decoded), ['format'], Object.keys(content))
      ensure(data.format === FORMAT_VERSION, `format must be ${FORMAT_VERSION}`)

      const read = <T extends { id: string }>(kind: keyof Content, build: (value: unknown) => T): T[] => {
        where = name
        const items = data[kind] ?? []
        ensure(Array.isArray(items), `${kind} must be a list`)
        return items.map((raw, index) => {
          where = `${name}, ${kind}[${index}]`
          const built = build(raw)
          const other = seen.get(built.id)
          ensure(other === undefined, `id ${JSON.stringify(built.id)} is already used in ${other}`)
          seen.set(built.id, name)
          return built
        })
      }
      content.milestones.push(...read('milestones', milestone))
      content.activities.push(...read('activities', activity))
      content.notes.push(...read('notes', note))
      content.links.push(...read('links', link))
    } catch (error) {
      throw new ContentError(`${where}: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
    }
  }

  content.milestones.sort(byAge)
  content.activities.sort(byAge)
  content.notes.sort(byAge)
  return content // links keep the order they are listed in
}
