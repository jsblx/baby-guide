import { readFileSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { describe, expect, test } from 'vitest'
import { contentDir, loadContent } from '../../server/content.ts'
import type { HseMilestones } from '../../update/readers/hse.ts'
import { readPage } from '../../update/readers/index.ts'
import { nhsCode } from '../../update/readers/nhs.ts'
import { contentFile, update } from '../../update/run.ts'
import { SITES, type Site } from '../../update/sources.ts'
import { bullets, CDC_SITE, fakeWeb, HSE_SITE, hseMilestones, MEDLINE_SITE, milestonesPage, NHS_SITE } from './update-pages.ts'
import { tempFolder } from './temp-folder.ts'

const repository = path.resolve(import.meta.dirname, '../../..')
const file = path.join(repository, 'web/update/sources.ts')
const pages = SITES.flatMap((site) => site.pages)

test('the sources, in order, are read over https, and those that are only linked to are not among them', () => {
  expect(SITES.map(({ key }) => key)).toEqual(['nhs', 'medlineplus', 'hse'])
  for (const { url } of pages) expect(url).toMatch(/^https:\/\//)
  const fetched = pages.map(({ url }) => new URL(url).host)
  const linked = loadContent(contentDir).links.map(({ url }) => new URL(url).host)
  for (const host of ['www.cdc.gov', 'www.who.int', 'www.unicef.org', 'www.zerotothree.org', 'www.healthychildren.org', 'caringforkids.cps.ca']) {
    expect(linked).toContain(host)
    expect(fetched).not.toContain(host)
  }
})

test('every chosen section is listed once, and an NHS one with its ages', () => {
  const lists = pages.flatMap((page) => {
    if (page.kind === 'nhs') return [{ take: page.take.map(nhsCode), leave: page.leave?.map(nhsCode) ?? [] }]
    if (page.kind !== 'hse-activities') return []
    return [{ take: page.take.map(({ code }) => code), leave: page.leave?.map(({ code }) => code) ?? [] }]
  })
  expect(lists).toHaveLength(9)
  for (const { take, leave } of lists) {
    expect(take.length).toBeGreaterThan(0)
    expect(new Set([...take, ...leave]).size).toBe(take.length + leave.length)
  }
  for (const page of pages) {
    if (page.kind !== 'nhs') continue
    for (const { heading, ages } of page.take) expect(ages && ages[0] <= ages[1], heading).toBe(true)
  }
})

// Codes cannot be proofread, so tests/fixtures/hse-codes.json records them.
test('no recorded HSE code is lost', () => {
  const recorded = JSON.parse(readFileSync(path.join(repository, 'web/tests/fixtures/hse-codes.json'), 'utf8')) as Record<
    string,
    Record<string, string[]>
  >
  expect(Object.keys(recorded)).toHaveLength(10)
  // The one for a range of ages, which was lost once.
  const openings = Object.values(recorded).flatMap((lists) => (lists.openings ? [lists.openings] : []))
  expect(openings).toHaveLength(4)
  for (const codes of openings) expect(codes).toContain('09d6ac12c081')
  const NAMES: Record<string, string> = { age_headings: 'ageHeadings' }
  const lost = Object.entries(recorded).flatMap(([url, lists]) => {
    const page = Object.entries(pages.find((entry) => entry.url === url) ?? {})
    return Object.entries(lists).flatMap(([name, codes]) => {
      const listed = JSON.stringify(page.find(([key]) => key === (NAMES[name] ?? name)) ?? null)
      return codes.filter((code) => !listed.includes(`"${code}"`)).map((code) => `${code} from ${name} of ${url}`)
    })
  })
  expect(lost).toEqual([])
})

test('the listed milestone pages accept an age range in months before a milestone', () => {
  const listed = pages.filter((page): page is HseMilestones => page.kind === 'hse-milestones')
  expect(listed).toHaveLength(4)
  const sentence = 'Between 3 and 5 months your baby may hum.'
  const list = '<p>Your baby may:</p><ul><li>wave 2 months Wiggl</li></ul>'
  for (const { openings } of listed) {
    for (const [text, title] of [
      [`<p>${sentence}</p>`, sentence],
      [`<p>Between 3 and 5 months your baby may:</p>${bullets('hum')}`, 'Hum'],
    ] as const) {
      const found = readPage(hseMilestones([2], { openings }), milestonesPage(['2 months']).replace(list, text))
      expect(found.milestones[0]!.title).toBe(title)
    }
  }
})

describe('the source list', () => {
  const text = readFileSync(file, 'utf8')

  test('is plain text in short lines without dates', () => {
    for (const line of text.split('\n')) {
      expect(line).toMatch(/^[ -~]{0,100}$/)
      expect(line).not.toMatch(/\b20\d\d-\d\d-\d\d\b/)
    }
  })

  /**
   * Every text in it is an address, a name, a code, a label of ours, what a source's terms require to
   * be said, or a heading of the NHS, whose licence allows it.
   */
  test('holds no wording of a source', () => {
    const LABEL = /^((talking|social), \d+-\d+ months, (part|aside) \d+|warning signs)$/
    const CODE = /^[0-9a-f]{12}$/
    const OURS = [
      LABEL,
      CODE,
      /^https:\/\/[\w./-]+$/,
      /^[a-z0-9/.-]*$/, // a key, an area, or a piece of an address
      /^NHS website$/,
      /^MedlinePlus, National Library of Medicine$/,
      /^HSE, Health Service Executive \(Ireland\)$/,
      /^Source: MedlinePlus, National Library of Medicine$/,
      /^Information from the NHS website, as at \{DDMMYY\}$/,
      /^Information from the NHS website is licensed under the Open Government Licence v3\.0$/,
      /^Written for people who live in England\.$/,
    ]
    const headings = pages.flatMap((page) => (page.kind === 'nhs' ? [...page.take, ...(page.leave ?? [])] : [])).map(({ heading }) => heading)
    const strings: string[] = []
    const visit = (node: ts.Node) => {
      if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) strings.push(node.text)
      ts.forEachChild(node, visit)
    }
    visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest))
    expect(strings.length).toBeGreaterThan(200)
    expect(strings.filter((words) => !headings.includes(words) && !OURS.some((form) => form.test(words)))).toEqual([])
    // Only this form, so that nobody labels a section with its heading.
    for (const page of pages) {
      if (page.kind !== 'hse-activities' && page.kind !== 'hse-milestones') continue
      for (const { label, code } of [...('take' in page ? page.take : []), ...(page.leave ?? [])]) {
        expect(label).toMatch(LABEL)
        expect(code).toMatch(CODE)
      }
    }
  })
})

// What the updater of the Python app, which this one replaced, had and gave. It was recorded when
// that app was removed. sites.json is a second copy of the list in sources.ts, so that nothing in
// there changes by accident: change both. official.json holds the ids that ticks are stored under.
describe('compared with the updater of the Python app', () => {
  const recorded = (name: string) =>
    JSON.parse(readFileSync(path.join(repository, 'web/tests/fixtures/python', name), 'utf8')) as unknown

  test('the sites, pages, sections and codes are the same', () => {
    expect(SITES).toEqual(recorded('sites.json'))
  })

  test('the same pages give the same file, with the same ids', async () => {
    const dataDir = path.join(tempFolder(), 'data')
    const sites: Site[] = [NHS_SITE, MEDLINE_SITE, CDC_SITE, HSE_SITE]
    expect(await update(dataDir, { sites, day: '2025-03-14', fetcher: fakeWeb().fetcher, say: () => {} })).toBe(true)
    expect(JSON.parse(readFileSync(contentFile(dataDir), 'utf8'))).toEqual(recorded('official.json'))
  })
})
