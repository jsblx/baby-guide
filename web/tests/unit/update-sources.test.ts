import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { describe, expect, test } from 'vitest'
import { contentDir, loadContent } from '../../server/content.ts'
import type { HseMilestones } from '../../update/readers/hse.ts'
import { readPage } from '../../update/readers/index.ts'
import { nhsCode } from '../../update/readers/nhs.ts'
import { contentFile, update } from '../../update/run.ts'
import { SITES, type Site } from '../../update/sources.ts'
import { bullets, CDC_SITE, fakeWeb, HSE_SITE, hseMilestones, MEDLINE_SITE, milestonesPage, NHS_SITE, PAGES } from './update-pages.ts'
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

// As long as the Python app is there, its updater and this one are the same. These need python3.
describe.skipIf(!existsSync(path.join(repository, 'app/update')))('compared with the updater of the Python app', () => {
  const python = (code: string, input: unknown) =>
    JSON.parse(
      execFileSync('python3', ['-c', code], {
        cwd: repository,
        encoding: 'utf8',
        input: JSON.stringify(input),
        env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
      }),
    ) as unknown

  const LIST_SITES = `
import json
from dataclasses import fields
from app.update.sources import SITES
KINDS = {"NhsPage": "nhs", "MedlineSummary": "medlineplus", "HseMilestones": "hse-milestones", "HseActivities": "hse-activities"}
NAMES = {"age_headings": "ageHeadings", "licence_url": "licenceUrl"}
def filled(pairs):
    # What is left out here has its default there. 0 stays: it is a number that says something.
    return {NAMES.get(key, key): plain(value) for key, value in pairs if value is not None and value is not False and value != () and value != ""}
def plain(value):
    if hasattr(value, "_asdict"):
        return filled(value._asdict().items())
    if type(value).__name__ in KINDS:
        return {"kind": KINDS[type(value).__name__], **filled((f.name, getattr(value, f.name)) for f in fields(value))}
    if hasattr(value, "pages"):
        return filled((f.name, getattr(value, f.name)) for f in fields(value))
    if isinstance(value, (list, tuple)):
        return [plain(entry) for entry in value]
    return value
print(json.dumps(plain(SITES)).replace("{date:%d%m%y}", "{DDMMYY}"))
`

  test('the sites, pages, sections and codes are the same', () => {
    expect(python(LIST_SITES, null)).toEqual(SITES)
  })

  const UPDATE = `
import json, sys, tempfile
from datetime import date
from pathlib import Path
from app.update import run
from tests.test_sources import FAKE_MLP, FAKE_NHS
from tests.test_update import FIRST, SECOND, FakeWeb, fetcher
pages = json.load(sys.stdin)
with tempfile.TemporaryDirectory() as folder:
    assert run.update(folder, (FAKE_NHS, FAKE_MLP, FIRST, SECOND), fetcher(FakeWeb(pages)), date(2025, 3, 14), lambda line: None)
    print((Path(folder) / run.FOLDER / run.FILE).read_text(encoding="utf-8"))
`

  test('the same pages give the same file, with the same ids', async () => {
    const dataDir = path.join(tempFolder(), 'data')
    const sites: Site[] = [NHS_SITE, MEDLINE_SITE, CDC_SITE, HSE_SITE]
    expect(await update(dataDir, { sites, day: '2025-03-14', fetcher: fakeWeb().fetcher, say: () => {} })).toBe(true)
    expect(JSON.parse(readFileSync(contentFile(dataDir), 'utf8'))).toEqual(python(UPDATE, PAGES))
  })
})
