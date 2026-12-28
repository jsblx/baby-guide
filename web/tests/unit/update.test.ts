import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import { loadContent } from '../../server/content.ts'
import { defaultDataDir } from '../../server/start.ts'
import type { Content } from '../../shared/content.ts'
import { fingerprint } from '../../update/readers/sections.ts'
import { contentFile, update } from '../../update/run.ts'
import type { Site } from '../../update/sources.ts'
import { openApp } from './test-app.ts'
import { tempFolder } from './temp-folder.ts'
import {
  ACTIVITIES_PAGE, ACTIVITIES_URL, ageSection, answer, CDC_SITE, CDC_TITLE, CDC_URL, fakeWeb, HSE_SITE, hseActivities, hsePage,
  MEDICAL, MEDLINE_SITE, MEDLINE_URL, MILESTONES_URL, milestonesPage, NHS_SITE, NHS_URL, picks,
} from './update-pages.ts'

const DAY = '2025-03-14'
const LATER = '2025-03-21'
const web = path.resolve(import.meta.dirname, '../..')

/** A data folder of its own, with what an update of it does and says. */
function dataFolder() {
  const dataDir = path.join(tempFolder(), 'data')
  const target = contentFile(dataDir)
  let said: string[] = []
  return {
    dataDir,
    target,
    run: (pages: Parameters<typeof fakeWeb>[0] = {}, sites: Site[] = [HSE_SITE], day = DAY) => {
      said = []
      return update(dataDir, { sites, day, fetcher: fakeWeb(pages).fetcher, say: (line) => said.push(line) })
    },
    said: () => said.join('\n'),
    text: () => readFileSync(target, 'utf8'),
    content: () => loadContent(path.dirname(target)),
    files: () => readdirSync(path.dirname(target)),
  }
}

const sourcesOf = ({ milestones, activities, notes }: Content) => [...milestones, ...activities, ...notes].map(({ source }) => source)

test('milestones and activities are saved with their source, and nothing else is', async () => {
  const { run, content, text, said } = dataFolder()
  expect(await run()).toBe(true)
  const { milestones, activities } = content()
  expect(milestones).toHaveLength(8)
  expect(milestones.find(({ area }) => area === 'language')).toMatchObject({
    title: 'Wave 2 months Chatt',
    description: 'Up to 2 months. Your baby may:',
    ageLabel: 'Up to 2 months',
    age: { start: 0, end: 2 },
    sample: false,
    source: { name: 'Second source', url: MILESTONES_URL, fetched: DAY },
  })
  expect(new Set(milestones.map(({ age }) => `${age.start}-${age.end}`))).toEqual(new Set(['0-2', '2-4']))
  const source = { name: 'Second source', url: ACTIVITIES_URL, fetched: DAY }
  for (const { id } of activities) expect(id).toMatch(/^hse-activity-[0-9a-f]{12}$/)
  const common = { area: 'language', sample: false, description: '', source }
  expect(Object.fromEntries(activities.map((item) => [item.title, item]))).toEqual({
    'Humming time': { id: expect.any(String) as string, title: 'Humming time', ...common, age: { start: 0, end: 12 }, steps: ['hum a tune', "Don't: rush"] },
    'Spoon in a tin': { id: expect.any(String) as string, title: 'Spoon in a tin', ...common, age: { start: 0, end: 12 }, steps: ['Put a spoon in a tin.'], videoUrl: 'https://example.org/v' },
    'Sock pairs': { id: expect.any(String) as string, title: 'Sock pairs', ...common, age: { start: 36, end: 60 }, steps: ['Match the socks.'] },
  })
  expect(text()).not.toMatch(/does not|Contact your|care card|Read on|Menu|Another page|Made-up words|part 1/)
  expect(said()).not.toContain('New on')
})

test('a section nobody has looked at is named and not saved, and the code given for it picks it', async () => {
  const { run, content, text, said } = dataFolder()
  const more = '<h2>Things to look for</h2><h3>Every day</h3><p>Is very quiet.</p>'
  const pages = { [ACTIVITIES_URL]: ACTIVITIES_PAGE.replace('<h2>Spoon', `${more}<h2>Spoon`) }
  expect(await run(pages)).toBe(true)
  const code = fingerprint('Things to look for > Every day')
  expect(said()).toContain(
    `New on ${ACTIVITIES_URL}, not used: Things to look for > Every day. Add it to web/update/sources.ts as "${code}".`,
  )
  expect(text()).not.toContain('quiet')

  const page = hseActivities([{ label: 'my own words', code }], picks('Humming time', 'Spoon games', 'For bigger ones', 'Worries'))
  expect(await run(pages, [{ ...HSE_SITE, pages: [page] }])).toBe(true)
  expect(content().activities.map(({ title }) => title)).toEqual(['Every day'])
  expect(text()).not.toContain('my own words')
})

test('blocks left out of milestones are said', async () => {
  const { run, text, said } = dataFolder()
  expect(await run({}, [CDC_SITE])).toBe(true)
  expect(said()).toContain(
    `Left out on ${CDC_URL}, under ${CDC_TITLE} > Made-up movement milestones, not saved: Ask a helper: Not a milestone`,
  )
  expect(text()).not.toContain('Not a milestone')
})

test('running again refreshes everything and keeps ids', async () => {
  const { run, content, files } = dataFolder()
  await run()
  const before = content().milestones.map(({ id }) => id)
  const activityIds = content().activities.map(({ id }) => id)
  expect(await run({ [MILESTONES_URL]: milestonesPage(['2 months', '4 months', '5 months']) }, [HSE_SITE], LATER)).toBe(true)
  const { milestones, activities } = content()
  expect(milestones).toHaveLength(12)
  expect(milestones.map(({ id }) => id)).toEqual(expect.arrayContaining(before))
  expect(activities.map(({ id }) => id)).toEqual(activityIds)
  expect(new Set(activities.map(({ source }) => source.fetched))).toEqual(new Set([LATER]))
  await run({ [MILESTONES_URL]: milestonesPage(['2 months', '4 months'], '!') })
  expect(content().milestones.every(({ title }) => title.endsWith('!'))).toBe(true)
  expect(files()).toEqual(['official.json'])
})

const missing = (number: number, name: string) => `"part ${number}" (${fingerprint(name)}) is missing`
const odd = '<table><tr><td>Match</td></tr></table>'
test.each<[string, string, string | number | Error | ReturnType<typeof answer>, string]>([
  ['server error', MILESTONES_URL, 500, 'HTTP 500'],
  ['no network', MILESTONES_URL, new Error('network is down'), 'network is down'],
  ['cut off', ACTIVITIES_URL, ACTIVITIES_PAGE.slice(0, 300), 'incomplete'],
  ['page gone', ACTIVITIES_URL, 404, 'HTTP 404'],
  ['malformed redirect', ACTIVITIES_URL, answer(302, { Location: 'http://[not-an-address' }), 'malformed'],
  ['malformed video link', ACTIVITIES_URL, ACTIVITIES_PAGE.replace('https://example.org/v', 'http://[not-an-address'), 'malformed'],
  ['age missing', MILESTONES_URL, milestonesPage(['2 months']), 'at 4 months'],
  ['area missing', MILESTONES_URL, hsePage(ageSection('2 months') + ageSection('4 months', { areas: 3 })), 'cognitive at 4 months'],
  ['few activities', ACTIVITIES_URL, hsePage('<h2>One</h2><p>Only.</p>'), missing(1, 'Humming time')],
  ['section moved', ACTIVITIES_URL, ACTIVITIES_PAGE.replace('<h2>Spoon games</h2>', '<h2>Other</h2>'), missing(2, 'Spoon games > Spoon in a tin')],
  [
    'section twice',
    ACTIVITIES_URL,
    ACTIVITIES_PAGE.replace('<h2>Spoon', '<h2>Humming time</h2><p>Sing.</p><h2>Spoon'),
    `"part 1" (${fingerprint('Humming time')}) is there more than once`,
  ],
  ['section empty', ACTIVITIES_URL, ACTIVITIES_PAGE.replace('<p>Match the socks.</p>', ''), '"For bigger ones > Sock pairs" has no text'],
  ['odd layout in a section', ACTIVITIES_URL, ACTIVITIES_PAGE.replace('<p>Match the socks.</p>', odd), '"For bigger ones > Sock pairs", there is a <table>'],
  ['new layout', MILESTONES_URL, '<html><body>New</body></html>', 'article text was not found'],
  [
    'warning heading gone',
    MILESTONES_URL,
    milestonesPage(['2 months', '4 months']).replace(`<h2>${MEDICAL}</h2><p>Contact your GP if your baby:</p>`, ''),
    'a warning sign',
  ],
])('a failed or partial fetch keeps the last good content: %s', async (_, url, page, reason) => {
  const { run, text, said, files } = dataFolder()
  await run()
  const good = text()
  expect(await run({ [url]: page }, [HSE_SITE], LATER)).toBe(false)
  expect(text()).toBe(good)
  expect(files()).toEqual(['official.json'])
  const failed = said().split('\n').filter((line) => line.startsWith('FAILED, Second source: '))
  expect(failed).toHaveLength(1)
  expect(failed[0]).toContain(url)
  expect(failed[0]).toContain(reason)
  expect(said()).toContain('Kept the last good content from Second source.')
  expect(said()).toContain('Nothing was updated. The last good content was kept.')
})

test('a renamed section is named with its new code', async () => {
  const { run, said } = dataFolder()
  await run({ [ACTIVITIES_URL]: ACTIVITIES_PAGE.replace('<h2>Spoon games</h2>', '<h2>Other</h2>') })
  const name = 'Other > Spoon in a tin'
  expect(said()).toContain(`${name}. Add it to web/update/sources.ts as "${fingerprint(name)}"`)
})

test('content the app would refuse is not saved', async () => {
  const { run, text, said, files } = dataFolder()
  await run()
  const good = text()
  expect(await run({}, [{ ...HSE_SITE, name: ' ' }])).toBe(false)
  expect(text()).toBe(good)
  expect(said()).toContain('source name must be text')
  expect(files()).toEqual(['official.json'])
})

test('a source that refuses is respected, and the others are still used', async () => {
  const { dataDir, content } = dataFolder()
  const { fetcher, asked } = fakeWeb({ 'https://first.example/robots.txt': 403 })
  const said: string[] = []
  expect(await update(dataDir, { sites: [CDC_SITE, HSE_SITE], day: DAY, fetcher, say: (line) => said.push(line) })).toBe(false)
  expect(asked.filter((url) => url.includes('first.example'))).toEqual(['https://first.example/robots.txt'])
  expect(said.join('\n')).toMatch(/FAILED, First source: first\.example refuses automated access \(HTTP 403/)
  expect(said).toContain('There is no content from First source yet.')
  expect(new Set(sourcesOf(content()).map(({ name }) => name))).toEqual(new Set(['Second source']))
})

test('a source that fails keeps its own content while the others refresh, and joins again later', async () => {
  const { run, content, said } = dataFolder()
  const both = [CDC_SITE, HSE_SITE]
  const days = () => Object.fromEntries(sourcesOf(content()).map(({ name, fetched }) => [name, fetched]))
  expect(await run({}, both)).toBe(true)
  expect(content().milestones).toHaveLength(12)
  expect(await run({ [CDC_URL]: 500 }, both, LATER)).toBe(false)
  expect(said()).toContain('Kept the last good content from First source.')
  expect(content().milestones).toHaveLength(12)
  expect(days()).toEqual({ 'First source': DAY, 'Second source': LATER })
  expect(await run({}, both, LATER)).toBe(true)
  expect(days()).toEqual({ 'First source': LATER, 'Second source': LATER })
})

test('when every source fails at first, the reasons are given and nothing is written', async () => {
  const { run, said, target } = dataFolder()
  expect(await run({ [CDC_URL]: 500, [MILESTONES_URL]: 500 }, [CDC_SITE, HSE_SITE])).toBe(false)
  expect(existsSync(target)).toBe(false)
  for (const text of ['FAILED, First source', 'FAILED, Second source', 'no fetched content yet']) expect(said()).toContain(text)
})

test('a broken file is replaced', async () => {
  const { run, target, content } = dataFolder()
  await run()
  for (const broken of ['{', 'null', '{"milestones": 1, "activities": [null, 2]}']) {
    writeFileSync(target, broken)
    expect(await run()).toBe(true)
    expect(content().activities).toHaveLength(3)
  }
})

test('the app shows what was fetched, with the words that the terms ask for', async () => {
  const { run, dataDir } = dataFolder()
  expect(await run({}, [NHS_SITE, MEDLINE_SITE, HSE_SITE])).toBe(true)
  const { get } = await openApp(dataDir)
  const { milestones, activities, notes, links } = await get<Content>('/api/content')
  expect([milestones.length, activities.length, notes.length]).toEqual([8, 6, 1])
  expect(links.length).toBeGreaterThan(0)
  expect(activities.find(({ id }) => id.startsWith('nhs-'))!.source).toEqual({
    name: 'NHS website',
    url: NHS_URL,
    fetched: DAY,
    attribution: 'Information from the NHS website, as at 140325',
    licence: 'Information from the NHS website is licensed under the Open Government Licence v3.0',
    licenceUrl: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/',
    note: 'Written for people who live in England.',
  })
  expect(notes[0]!.source).toEqual({
    name: 'MedlinePlus, National Library of Medicine',
    url: MEDLINE_URL,
    fetched: DAY,
    attribution: 'Source: MedlinePlus, National Library of Medicine',
  })
})

// tests/test_sources.py: test_refreshing_again_does_not_double_anything_and_a_failure_keeps_each_part
test('running again doubles nothing from the NHS and MedlinePlus, and a failure keeps each part', async () => {
  const { run, content } = dataFolder()
  const sites = [NHS_SITE, MEDLINE_SITE, HSE_SITE]
  const ids = () => [...content().activities, ...content().notes].map(({ id }) => id)
  expect(await run({}, sites)).toBe(true)
  const before = ids()
  expect(before).toHaveLength(7)
  expect(await run({}, sites, LATER)).toBe(true)
  expect(ids()).toEqual(before)
  const changed = '<html><body>New</body></html>'
  expect(await run({ [NHS_URL]: changed, [MEDLINE_URL]: changed }, sites, LATER)).toBe(false)
  expect(ids()).toEqual(before)
})

// tests/test_update.py: test_the_command_writes_to_the_given_data_folder
test.each([
  ['--data-dir', ['--data-dir', '/given'], { APP_DATA_DIR: '/other' }, '/given'],
  ['APP_DATA_DIR', [], { APP_DATA_DIR: '/given' }, '/given'],
  ['neither', [], { APP_DATA_DIR: '' }, defaultDataDir],
])('the command writes to the folder of the app, and ends with an error if a source failed: %s', async (_, args, env, folder) => {
  const exit = vi.spyOn(process, 'exit').mockReturnValue(undefined as never)
  onTestFinished(() => {
    vi.doUnmock('../../update/run.ts')
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    vi.resetModules()
  })
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value)
  vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'update.ts', ...args])
  for (const [isComplete, code] of [[true, 0], [false, 1]] as const) {
    vi.resetModules()
    const run = vi.fn(() => Promise.resolve(isComplete))
    vi.doMock('../../update/run.ts', () => ({ update: run }))
    await import('../../scripts/update.ts')
    expect(run.mock.calls).toEqual([[folder]])
    expect(exit).toHaveBeenLastCalledWith(code)
  }
})

test('the command says which options there are, and asks no site', () => {
  const { status, stdout } = spawnSync(process.execPath, ['scripts/update.ts', '--help'], { cwd: web, encoding: 'utf8' })
  expect([status, stdout]).toEqual([0, expect.stringContaining('--data-dir')])
  expect(stdout).not.toContain('Fetching')
})

test('the command refuses an unknown option, before it asks any site', () => {
  const { status, stderr } = spawnSync(process.execPath, ['scripts/update.ts', '--data', 'x'], { cwd: web, encoding: 'utf8' })
  expect([status, stderr]).toEqual([1, expect.stringContaining("Unknown option '--data'")])
})

test.skipIf(!existsSync(path.join(web, '../.git')))('git ignores what is fetched', () => {
  const file = contentFile(defaultDataDir)
  // Leaves out the list of whoever runs this.
  const ignored = execFileSync('git', ['-c', 'core.excludesFile=', 'check-ignore', '--no-index', file], { cwd: web, encoding: 'utf8' })
  expect(ignored.trim()).toBe(file)
})
