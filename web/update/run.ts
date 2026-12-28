import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { contentDir, FORMAT_VERSION, loadContent } from '../server/content.ts'
import { parts, today } from '../shared/dates.ts'
import { Fetcher } from './fetch.ts'
import { readPage, type SourcePage } from './readers/index.ts'
import {
  ReadError, type FoundActivity, type FoundMilestone, type FoundNote, type NewSection, type Reading,
} from './readers/types.ts'
import { SITES, type Site } from './sources.ts'

/**
 * Fetches every page of every site and rewrites the fetched content file.
 *
 * A site's part of the file is replaced only when all of its pages were fetched and read and the
 * result passes the app's own content checks. Otherwise the site keeps what it gave the last time.
 * The file is swapped in whole.
 *
 * It is in the data folder, which git ignores: the text of the sources must never be committed.
 */
export const contentFile = (dataDir: string) => path.join(dataDir, 'content/official.json')

const KINDS = ['milestones', 'activities', 'notes'] as const
/** Items as they are in the file. Its own checks are those of server/content.ts. */
type Items = Record<(typeof KINDS)[number], object[]>
type Say = (line: string) => void

const noItems = (): Items => ({ milestones: [], activities: [], notes: [] })
const digest = (...words: string[]) => createHash('sha256').update(words.join('\n')).digest('hex').slice(0, 12)
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

function sourceOf(site: Site, url: string, day: string) {
  const [year, month, date] = parts(day)
  const compact = [date, month, year % 100].map((number) => String(number).padStart(2, '0')).join('')
  return {
    name: site.name,
    url,
    fetched: day,
    ...(site.attribution && { attribution: site.attribution.replace('{DDMMYY}', compact) }),
    ...(site.licence && { licence: site.licence }),
    ...(site.licenceUrl && { licence_url: site.licenceUrl }),
    ...(site.note && { note: site.note }),
  }
}

type Sourced<T> = { found: T; source: ReturnType<typeof sourceOf> }

/** One page, with what has to be looked at by a person said. */
async function readFrom(page: SourcePage, fetcher: Fetcher, say: Say): Promise<Reading> {
  const sayNew = (unlisted: NewSection[]) => {
    for (const { name, entry } of unlisted) {
      say(`New on ${page.url}, not used: ${name}. Add it to web/update/sources.ts as ${entry}.`)
    }
  }
  const text = await fetcher.page(page.url)
  try {
    const found = readPage(page, text)
    sayNew(found.unlisted)
    for (const { section, text: words } of found.leftOut) {
      say(`Left out on ${page.url}, under ${section}, not saved: ${words}`)
    }
    return found
  } catch (error) {
    if (error instanceof ReadError) sayNew(error.unlisted)
    throw new ReadError(`${page.url}: ${messageOf(error)}`)
  }
}

/** Everything from one site, in the format of the content files. */
async function collect(site: Site, fetcher: Fetcher, day: string, say: Say): Promise<Items> {
  const milestones: Sourced<FoundMilestone>[] = []
  const activities: Sourced<FoundActivity>[] = []
  const notes: Sourced<FoundNote>[] = []
  for (const page of site.pages) {
    const reading = await readFrom(page, fetcher, say)
    const source = sourceOf(site, page.url, day)
    milestones.push(...reading.milestones.map((found) => ({ found, source })))
    activities.push(...reading.activities.map((found) => ({ found, source })))
    notes.push(...reading.notes.map((found) => ({ found, source })))
  }

  // A milestone is shown from the age before its own that the site has, to its own.
  const ages = [...new Set(milestones.map(({ found }) => found.by))].sort((a, b) => a - b)
  const since = (by: number) => ages[ages.indexOf(by) - 1] ?? 0
  // The ids are those of the Python app: ticks and memories are stored under them.
  const items = noItems()
  const seen = new Set<string>()
  for (const { found, source } of milestones) {
    const { by, area, title, description, age_label } = found
    const id = `${site.key}-milestone-${by}m-${digest(area, title)}`
    if (seen.has(id)) continue
    seen.add(id)
    const age_months = { from: since(by), to: by }
    items.milestones.push({ id, title, area, age_months, description, source, ...(age_label && { age_label }) })
  }
  for (const { found, source } of activities) {
    const base = `${site.key}-activity-${digest(source.url, found.title)}`
    let id = base
    for (let number = 2; seen.has(id); number++) id = `${base}-${number}`
    seen.add(id)
    items.activities.push({ id, ...found, source })
  }
  for (const { found, source } of notes) {
    items.notes.push({ id: `${site.key}-note-${digest(source.url)}`, ...found, source })
  }
  return items
}

/** Checks the items as the app would. With `save`, then swaps them in whole. */
function check(items: Items, target: string, save = false) {
  const folder = path.dirname(target)
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const draftFolder = mkdtempSync(path.join(folder, 'draft-'))
  try {
    const draft = path.join(draftFolder, path.basename(target))
    writeFileSync(draft, JSON.stringify({ format: FORMAT_VERSION, ...items }, null, 2))
    loadContent(contentDir, draftFolder)
    if (save) renameSync(draft, target)
  } finally {
    rmSync(draftFolder, { recursive: true, force: true })
  }
}

/** What the file holds now; nothing if it cannot be read. */
function savedItems(target: string): Items {
  const items = noItems()
  try {
    const data = JSON.parse(readFileSync(target, 'utf8')) as Partial<Record<string, unknown>> | null
    for (const kind of KINDS) {
      const list: unknown = data?.[kind]
      if (Array.isArray(list)) items[kind] = list.filter((item) => typeof item === 'object' && item !== null) as object[]
    }
  } catch {
    // Not there yet, or broken: then there is nothing to keep.
  }
  return items
}

function ofSite(items: Items, site: Site): Items {
  const own = noItems()
  for (const kind of KINDS) {
    own[kind] = items[kind].filter((item) => 'id' in item && String(item.id).startsWith(`${site.key}-`))
  }
  return own
}

function join(...parts: Items[]): Items {
  const all = noItems()
  for (const kind of KINDS) all[kind] = parts.flatMap((part) => part[kind])
  return all
}

const count = (items: Items) => KINDS.map((kind) => `${items[kind].length} ${kind}`).join(', ')

export interface UpdateOptions {
  sites?: Site[]
  fetcher?: Fetcher
  day?: string
  say?: Say
  /**
   * With it the file is also saved after every site, not only at the end, and then this is called;
   * `ok` tells whether the site was refreshed.
   */
  report?: (site: Site, ok: boolean) => void
}

/** Refreshes the content. True if every site was refreshed. */
export async function update(
  dataDir: string,
  { sites = SITES, fetcher = new Fetcher(), day = today(), say = console.log, report }: UpdateOptions = {},
): Promise<boolean> {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  const target = contentFile(dataDir)
  const previous = savedItems(target)
  let combined = noItems()
  let fresh = 0
  for (const [index, site] of sites.entries()) {
    let ok = false
    say(`Fetching from ${site.name} ...`)
    let items: Items
    try {
      items = await collect(site, fetcher, day, say)
      check(items, target)
      if (report) check(join(combined, items, ...sites.slice(index + 1).map((later) => ofSite(previous, later))), target, true)
      fresh += 1
      ok = true
      say(`Got ${count(items)} from ${site.name}.`)
    } catch (error) {
      say(`FAILED, ${site.name}: ${messageOf(error)}`)
      items = ofSite(previous, site)
      const kept = KINDS.some((kind) => items[kind].length)
      say(kept ? `Kept the last good content from ${site.name}.` : `There is no content from ${site.name} yet.`)
    }
    combined = join(combined, items)
    report?.(site, ok)
  }

  const nothing =
    'Nothing was updated. ' +
    (existsSync(target) ? 'The last good content was kept.' : 'There is no fetched content yet.')
  if (!fresh) {
    say(nothing)
    return false
  }
  try {
    check(combined, target, true)
  } catch (error) {
    say(`FAILED to save: ${messageOf(error)}`)
    say(nothing)
    return false
  }
  say(`Saved ${count(combined)} to ${target}`)
  if (!report) say('Restart the app to see them.')
  return fresh === sites.length
}
