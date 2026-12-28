// @vitest-environment jsdom
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { describe, expect, onTestFinished, test, vi } from 'vitest'
import { contentDir, loadContent } from '../../../server/content.ts'
import type { Content } from '../../../shared/content.ts'
import { CLIENT_NAME, FetchError, send, SiteRefused, type Answer } from '../../../update/fetch.ts'
import { parsePage } from '../../../update/page.ts'
import { shape } from '../../../update/readers/cdc.ts'
import type { HseMilestones } from '../../../update/readers/hse.ts'
import { readPage } from '../../../update/readers/index.ts'
import { nhsCode } from '../../../update/readers/nhs.ts'
import { blocks, BREAK, fingerprint, sections, steps } from '../../../update/readers/sections.ts'
import { ReadError, type CodePick } from '../../../update/readers/types.ts'
import { contentFile, update } from '../../../update/run.ts'
import { SITES, type Site } from '../../../update/sources.ts'
import { tempFolder } from '../temp-folder.ts'
import {
  ACTIVITIES_PAGE, ACTIVITIES_URL, ageSection, answer, bullets, CDC_PAGE, CDC_SITE, CDC_TIPS, CDC_TITLE, CDC_URL, cdcChecklist, DO,
  DONT, fakeWeb, HSE_SITE, hseActivities, hseMilestones, hsePage, MEDICAL, MILESTONES_URL, milestonesPage, picks,
} from '../update-pages.ts'
import { openCase } from './support.tsx'

// The source updater. Every page here is made up; nothing touches the network.

const web = path.resolve(import.meta.dirname, '../../..')
const DAY = '2025-03-14'
const LATER = '2025-03-21'
const TWO = [CDC_SITE, HSE_SITE]
type Pages = NonNullable<Parameters<typeof fakeWeb>[0]>

/** The ReadError that this ends with, whose message must match. */
function failure(read: () => unknown, message: string | RegExp = ''): ReadError {
  try {
    read()
  } catch (error) {
    expect(error).toBeInstanceOf(ReadError)
    const failed = error as ReadError
    if (typeof message === 'string') expect(failed.message).toContain(message)
    else expect(failed.message).toMatch(message)
    return failed
  }
  throw new Error('It was read.')
}

describe('UpdateTest', () => {
  function setUp() {
    const dataDir = path.join(tempFolder(), 'data')
    const target = contentFile(dataDir)
    let said: string[] = []
    const updateFrom = ({ fetcher }: ReturnType<typeof fakeWeb>, sites: Site[] = [HSE_SITE], day = DAY) => {
      said = []
      return update(dataDir, { sites, day, fetcher, say: (line) => said.push(line) })
    }
    const fetched = () => loadContent(path.dirname(target))
    return {
      dataDir,
      target,
      updateFrom,
      run: (pages: Pages = {}, sites?: Site[], day?: string) => updateFrom(fakeWeb(pages), sites, day),
      fetched,
      said: () => said,
      text: () => readFileSync(target, 'utf8'),
      files: () => readdirSync(path.dirname(target)),
      names: () => new Set([...fetched().milestones, ...fetched().activities].map(({ source }) => source.name)),
      assertSaid: (...texts: string[]) => {
        for (const text of texts) expect(said.join('\n')).toContain(text)
      },
    }
  }
  const FILE = ['official.json']

  test('test_milestones_and_activities_are_saved_with_their_source', async () => {
    const { run, fetched } = setUp()
    expect(await run()).toBe(true)
    const { milestones, activities } = fetched()
    expect(milestones).toHaveLength(8)
    expect(milestones.filter(({ area }) => area === 'language')[0]!.title).toBe('Wave 2 months Chatt')
    expect(milestones[0]!.description).toBe('Up to 2 months. Your baby may:')
    expect(new Set(milestones.map(({ age }) => `${age.start}-${age.end}`))).toEqual(new Set(['0-2', '2-4']))
    expect(activities.length).toBeGreaterThan(0)
    for (const { source, sample } of [...milestones, ...activities]) {
      expect([source.name, source.fetched]).toEqual(['Second source', '2025-03-14'])
      expect(sample).toBe(false)
    }
    expect(new Set(milestones.map(({ source }) => source.url))).toEqual(new Set([MILESTONES_URL]))
    expect(new Set(activities.map(({ source }) => source.url))).toEqual(new Set([ACTIVITIES_URL]))
  })

  test('test_warning_signs_and_page_furniture_are_not_milestones', async () => {
    const { run, text } = setUp()
    await run()
    for (const unwanted of ['does not', 'Contact your', 'care card', 'Read on', 'Menu', 'Another page', 'Made-up words']) {
      expect(text()).not.toContain(unwanted)
    }
  })

  test('test_activities_keep_their_steps_video_and_age', async () => {
    const { run, fetched } = setUp()
    await run()
    const activities = Object.fromEntries(fetched().activities.map((item) => [item.title, item]))
    expect(new Set(Object.keys(activities))).toEqual(new Set(['Humming time', 'Spoon in a tin', 'Sock pairs']))
    expect(activities['Humming time']!.steps).toEqual(['hum a tune', "Don't: rush"])
    const box = activities['Spoon in a tin']!
    expect([box.steps, box.videoUrl]).toEqual([['Put a spoon in a tin.'], 'https://example.org/v'])
    expect(activities['Sock pairs']!.age).toEqual({ start: 36, end: 60 })
    expect([box.age, box.area]).toEqual([{ start: 0, end: 12 }, 'language'])
  })

  test('test_a_section_nobody_has_looked_at_is_named_and_not_saved', async () => {
    const { run, said, text } = setUp()
    await run()
    expect(said().join('\n')).not.toContain('New on')
    const more = '<h2>Things to look for</h2><h3>Every day</h3><p>Is very quiet.</p>'
    expect(await run({ [ACTIVITIES_URL]: ACTIVITIES_PAGE.replace('<h2>Spoon', `${more}<h2>Spoon`) })).toBe(true)
    const code = fingerprint('Things to look for > Every day')
    expect(said()).toContain(
      `New on ${ACTIVITIES_URL}, not used: Things to look for > Every day. Add it to web/update/sources.ts as "${code}".`,
    )
    expect(text()).not.toContain('quiet')
  })

  test('test_the_code_given_for_a_new_section_picks_it_and_its_title_comes_from_the_page', async () => {
    const { run, said, fetched, text } = setUp()
    const more = '<h2>Peekaboo behind a cloth</h2><p>Hide.</p>'
    const pages = { [ACTIVITIES_URL]: ACTIVITIES_PAGE.replace('<h2>Spoon', `${more}<h2>Spoon`) }
    await run(pages)
    const code = /as "([0-9a-f]+)"/.exec(said().join('\n'))![1]!
    const [milestones, activities] = HSE_SITE.pages
    if (activities?.kind !== 'hse-activities') throw new Error('This is another page.')
    const reader = { ...activities, take: [...activities.take, { label: 'my own words', code }] }
    expect(await run(pages, [{ key: 'hse', name: 'Second source', pages: [milestones!, reader] }])).toBe(true)
    expect(fetched().activities.map(({ title }) => title)).toContain('Peekaboo behind a cloth')
    expect(text()).not.toContain('my own words')
    expect(text()).not.toContain('part 1')
  })

  test('test_blocks_left_out_of_milestones_are_said', async () => {
    const { run, assertSaid, text } = setUp()
    expect(await run({}, [CDC_SITE])).toBe(true)
    assertSaid(
      `Left out on ${CDC_URL}, under ${CDC_TITLE} > Made-up movement milestones, not saved: Ask a helper: Not a milestone`,
    )
    expect(text()).not.toContain('Not a milestone')
  })

  test('test_running_again_refreshes_everything_and_keeps_ids', async () => {
    const { run, fetched, files } = setUp()
    await run()
    const before = fetched().milestones.map(({ id }) => id)
    const changed = milestonesPage(['2 months', '4 months', '5 months'])
    expect(await run({ [MILESTONES_URL]: changed }, undefined, LATER)).toBe(true)
    const { milestones, activities } = fetched()
    expect(milestones).toHaveLength(12)
    expect(milestones.map(({ id }) => id)).toEqual(expect.arrayContaining(before))
    expect(new Set(before).size).toBeLessThan(new Set(milestones.map(({ id }) => id)).size)
    expect(new Set(activities.map(({ source }) => source.fetched))).toEqual(new Set([LATER]))
    await run({ [MILESTONES_URL]: milestonesPage(['2 months', '4 months'], '!') })
    expect(fetched().milestones.every(({ title }) => title.endsWith('!'))).toBe(true)
    expect(files()).toEqual(FILE)
  })

  test('test_a_failed_or_partial_fetch_keeps_the_last_good_content', async () => {
    const { run, text, assertSaid } = setUp()
    await run()
    const good = text()
    const oneAreaShort = hsePage(ageSection('2 months') + ageSection('4 months', { areas: 3 }))
    const unmarkedWarning = milestonesPage(['2 months', '4 months']).replace(
      `<h2>${MEDICAL}</h2><p>Contact your GP if your baby:</p>`,
      '',
    )
    const missing = (number: number, name: string) => `"part ${number}" (${fingerprint(name)}) is missing`
    const odd = '<table><tr><td>Match</td></tr></table>'
    const broken: Record<string, [string, string | number | Error, string]> = {
      'server error': [MILESTONES_URL, 500, 'HTTP 500'],
      'no network': [MILESTONES_URL, new Error('network is down'), 'network is down'],
      'cut off': [ACTIVITIES_URL, ACTIVITIES_PAGE.slice(0, 300), 'incomplete'],
      'page gone': [ACTIVITIES_URL, 404, 'HTTP 404'],
      'age missing': [MILESTONES_URL, milestonesPage(['2 months']), 'at 4 months'],
      'area missing': [MILESTONES_URL, oneAreaShort, 'cognitive at 4 months'],
      'few activities': [ACTIVITIES_URL, hsePage('<h2>One</h2><p>Only.</p>'), missing(1, 'Humming time')],
      'section moved': [
        ACTIVITIES_URL,
        ACTIVITIES_PAGE.replace('<h2>Spoon games</h2>', '<h2>Other</h2>'),
        missing(2, 'Spoon games > Spoon in a tin'),
      ],
      'section twice': [
        ACTIVITIES_URL,
        ACTIVITIES_PAGE.replace('<h2>Spoon', '<h2>Humming time</h2><p>Sing.</p><h2>Spoon'),
        `"part 1" (${fingerprint('Humming time')}) is there more than once`,
      ],
      'section empty': [
        ACTIVITIES_URL,
        ACTIVITIES_PAGE.replace('<p>Match the socks.</p>', ''),
        '"For bigger ones > Sock pairs" has no text',
      ],
      'odd layout in a section': [
        ACTIVITIES_URL,
        ACTIVITIES_PAGE.replace('<p>Match the socks.</p>', odd),
        '"For bigger ones > Sock pairs", there is a <table>',
      ],
      'new layout': [MILESTONES_URL, '<html><body>New</body></html>', 'article text was not found'],
      'warning heading gone': [MILESTONES_URL, unmarkedWarning, 'a warning sign'],
    }
    for (const [name, [url, page, reason]] of Object.entries(broken)) {
      expect(await run({ [url]: page }), name).toBe(false)
      expect(text(), name).toBe(good)
      assertSaid('FAILED, Second source', url, reason, 'Kept the last good content')
    }
  })

  test('test_a_renamed_section_is_named_with_its_new_code', async () => {
    const { run, assertSaid } = setUp()
    expect(await run({ [ACTIVITIES_URL]: ACTIVITIES_PAGE.replace('<h2>Spoon games</h2>', '<h2>Other</h2>') })).toBe(false)
    const name = 'Other > Spoon in a tin'
    assertSaid(`${name}. Add it to web/update/sources.ts as "${fingerprint(name)}"`)
  })

  test('test_a_malformed_link_or_redirect_is_a_plain_failure_that_keeps_the_content', async () => {
    const { run, text, said, assertSaid } = setUp()
    await run()
    const good = text()
    const bad = 'http://[not-an-address'
    const pages: [string, string | Answer][] = [
      ['video link', ACTIVITIES_PAGE.replace('https://example.org/v', bad)],
      ['redirect', answer(302, { Location: bad })],
    ]
    for (const [name, page] of pages) {
      expect(await run({ [ACTIVITIES_URL]: page }), name).toBe(false)
      expect(text(), name).toBe(good)
      const failed = said().filter((line) => line.startsWith('FAILED, Second source: '))
      expect(failed, name).toHaveLength(1)
      expect(failed[0], name).toContain(ACTIVITIES_URL)
      assertSaid('Kept the last good content')
    }
  })

  test('test_content_the_app_would_refuse_is_not_saved', async () => {
    const { run, text, files, assertSaid } = setUp()
    await run()
    const good = text()
    expect(await run({}, [{ ...HSE_SITE, name: ' ' }])).toBe(false)
    expect(text()).toBe(good)
    assertSaid('source name must be text')
    expect(files()).toEqual(FILE)
  })

  test('test_every_source_is_used_and_saved_together', async () => {
    const { run, names, fetched, files } = setUp()
    expect(await run({}, TWO)).toBe(true)
    expect(names()).toEqual(new Set(['First source', 'Second source']))
    expect(fetched().milestones).toHaveLength(12)
    expect(files()).toEqual(FILE)
  })

  test('test_a_refusal_is_reported_respected_and_the_other_sources_still_used', async () => {
    const { updateFrom, names, assertSaid } = setUp()
    const pages = fakeWeb({ 'https://first.example/robots.txt': 403 })
    expect(await updateFrom(pages, TWO)).toBe(false)
    expect(pages.asked.filter((url) => url.includes('first.example'))).toEqual(['https://first.example/robots.txt'])
    assertSaid('FAILED, First source', 'first.example refuses automated access', 'HTTP 403')
    expect(names()).toEqual(new Set(['Second source']))
  })

  test('test_a_source_that_fails_keeps_its_own_content_while_the_others_refresh', async () => {
    const { run, fetched, assertSaid } = setUp()
    await run({}, TWO)
    expect(await run({ [CDC_URL]: 500 }, TWO, LATER)).toBe(false)
    assertSaid('HTTP 500', 'Kept the last good content from First source.')
    const days = Object.fromEntries(fetched().milestones.map(({ source }) => [source.name, source.fetched]))
    expect(days).toEqual({ 'First source': DAY, 'Second source': LATER })
    expect(fetched().milestones).toHaveLength(12)
  })

  test('test_when_every_source_fails_the_file_is_left_untouched', async () => {
    const { run, text, assertSaid } = setUp()
    await run({}, TWO)
    const good = text()
    expect(await run({ [CDC_URL]: 500, [MILESTONES_URL]: 500 }, TWO, LATER)).toBe(false)
    expect(text()).toBe(good)
    assertSaid('Nothing was updated. The last good content was kept.')
  })

  test('test_a_source_joins_when_it_works_again', async () => {
    const { run, names, assertSaid } = setUp()
    expect(await run({ [CDC_URL]: 500 }, TWO)).toBe(false)
    assertSaid('There is no content from First source yet.')
    expect(await run({}, TWO)).toBe(true)
    expect(names()).toEqual(new Set(['First source', 'Second source']))
  })

  test('test_when_every_source_fails_the_reasons_are_given', async () => {
    const { run, target, assertSaid } = setUp()
    expect(await run({ [CDC_URL]: 500, [MILESTONES_URL]: 500 }, TWO)).toBe(false)
    expect(existsSync(target)).toBe(false)
    assertSaid('FAILED, First source', 'FAILED, Second source', 'no fetched content yet')
  })

  test('test_the_app_shows_what_was_fetched', async () => {
    const { run, dataDir } = setUp()
    await run()
    const app = await openCase({}, dataDir)
    const shipped = loadContent(contentDir)
    expect((await app.get<Content>('/api/content')).milestones).toHaveLength(shipped.milestones.length + 8)
    const { html } = await app.page('/milestones')
    for (const text of ['Wave 4 months Frien', 'Second source', MILESTONES_URL, '2025-03-14']) expect(html).toContain(text)
    expect((await app.page('/ideas')).text).toContain('Spoon in a tin')
  })

  test('test_the_command_writes_to_the_given_data_folder', async () => {
    const { dataDir } = setUp()
    const exit = vi.spyOn(process, 'exit').mockReturnValue(undefined as never)
    onTestFinished(() => {
      vi.doUnmock('../../../update/run.ts')
      vi.unstubAllEnvs()
      vi.restoreAllMocks()
      vi.resetModules()
    })
    for (const [args, env, isComplete, code] of [
      [['--data-dir', dataDir], '', false, 1],
      [[], dataDir, true, 0],
    ] as const) {
      vi.resetModules()
      vi.stubEnv('APP_DATA_DIR', env)
      vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'update.ts', ...args])
      const run = vi.fn(() => Promise.resolve(isComplete))
      vi.doMock('../../../update/run.ts', () => ({ update: run }))
      await import('../../../scripts/update.ts')
      expect(exit).toHaveBeenLastCalledWith(code)
      expect(run.mock.calls).toEqual([[dataDir]])
    }
  })
})

const article = (body: string) => parsePage(`<div>${body}</div>`).find(({ tag }) => tag === 'div')!

describe('SectionsTest', () => {
  /** The path of each section and the text of its pieces; "/" marks where an expander was. */
  const names = (body: string) =>
    sections(article(body)).map(({ path, pieces }) => [
      path.join(' > '),
      pieces.map((piece) => (piece === BREAK ? '/' : typeof piece === 'string' ? piece : piece.text())).join(' '),
    ])

  test('test_paths_follow_the_headings_through_boxes_and_expanders', () => {
    expect(
      names(
        '<p>intro</p><section><div><h2>A</h2></div></section><div><p>a</p></div>' +
          '<details><summary> S </summary><div><p>s</p><h2>In</h2><p>in</p></div></details>' +
          '<p>again</p><h4>B</h4><p>b</p><h2>C</h2><p>c</p>',
      ),
    ).toEqual([['', 'intro'], ['A', 'a / / again'], ['A > S', 's'], ['A > S > In', 'in'], ['A > B', 'b'], ['C', 'c']])
  })

  test('test_page_furniture_is_left_out', () => {
    expect(
      names(
        '<h2>A</h2><nav>x</nav><aside><h2>x</h2></aside><figure>x</figure><script>x</script>' +
          "<div class='hse-care-card--urgent'><h3>x</h3></div><div class='hse-video'>x</div><p>&nbsp;</p><p>a</p>",
      ),
    ).toEqual([['', ''], ['A', 'a']])
  })

  test('test_a_heading_is_found_inside_an_unclosed_paragraph_or_another_element', () => {
    for (const body of ['<h2>A</h2><p>a<h2>B</h2><p>b</p>', '<h2>A</h2><p>a</p><article><h2>B</h2><p>b</p></article>']) {
      expect(names(body), body).toEqual([['', ''], ['A', 'a'], ['B', 'b']])
    }
  })
})

describe('BlocksTest', () => {
  const WARNING = 'Contact a doctor if your child:'
  const stepsOf = (body: string) => {
    const found = sections(article(body))
    expect(found).toHaveLength(1)
    return steps(blocks(found[0]!.pieces, 'Chatting'))
  }

  test('test_an_introduction_and_its_list_are_one_step', () => {
    const signs = bullets('is quiet', 'falls over')
    const both = 'is quiet; falls over'
    for (const [name, [body, step]] of Object.entries({
      'a warning': [`<p>${WARNING}</p>${signs}`, `${WARNING} ${both}`],
      'other wording': [`<p>Ring the nurse if</p>${signs}`, `Ring the nurse if ${both}`],
      'as a link': [`<p><a href='/x'>${WARNING}</a></p>${signs}`, `${WARNING} ${both}`],
      'in separate boxes': [`<div><p>${WARNING}</p></div><section><div>${signs}</div></section>`, `${WARNING} ${both}`],
      'two lists': [`<p>${WARNING}</p>${signs}<ol><li>cries</li></ol>`, `${WARNING} ${both}; cries`],
      'two introductions': [`<p>${WARNING}</p><p>is under 2 and:</p>${signs}`, `${WARNING} is under 2 and: ${both}`],
      'an empty paragraph between': [`<p>${WARNING}</p><p>&nbsp;</p>${signs}`, `${WARNING} ${both}`],
      'full sentences': [`<p>Try this:</p>${bullets('Sit.', 'Sing.')}`, 'Try this: Sit. Sing.'],
      'a list inside an entry': [
        `<p>${WARNING}</p><ul><li>is quiet<ul><li>at night</li></ul></li><li>cries</li></ul>`,
        `${WARNING} is quiet at night; cries`,
      ],
    } satisfies Record<string, [string, string]>)) {
      expect(stepsOf(`<p>Hum.</p>${body}<p>Sing.</p>`), name).toEqual(['Hum.', step, 'Sing.'])
    }
  })

  test('test_only_a_link_without_a_list_is_left_out', () => {
    expect(stepsOf("<p>Hum.</p><p><a href='/x'>Read more</a></p>")).toEqual(['Hum.'])
    expect(stepsOf("<p>Read this:</p><p><a href='/x'>More</a></p>")).toEqual(['Read this: More'])
  })

  test('test_what_does_not_fit_is_an_error_naming_the_section', () => {
    const expander = '<details><p>Hum.</p></details>'
    const failed = (body: string) => () => steps(blocks(sections(article(body))[0]!.pieces, 'Chatting'))
    for (const [name, [body, reason]] of Object.entries({
      'label, then text': [`${DONT}<p>rush</p>`, 'no list right after it'],
      'label, then an expander': [DONT + expander + bullets('rush'), 'no list right after it'],
      'label, then an empty list': [`${DONT}<ul></ul>${bullets('rush')}`, 'no list right after it'],
      'unknown label': [DO.replace('Do<', 'Avoid<') + bullets('rush'), "neither Do nor Don't"],
      'nothing after a colon': ['<p>Contact your GP if:</p>', 'nothing follows'],
      'a label after a colon': [`<p>Try:</p>${DO}${bullets('hum')}`, 'nothing follows'],
      'an expander after a colon': [`<p>Try:</p>${expander}${bullets('hum')}`, 'nothing follows'],
      'a list after an expander': [`<p>Contact your GP if</p>${expander}${bullets('hum')}`, 'nothing before it'],
      'loose text': [`<div>Contact your GP if</div>${bullets('is quiet')}`, 'not in a paragraph'],
      'loose text in a list': ['<ul>Never<li>rush</li></ul>', 'not in an entry'],
      'a table': ['<table><tr><td>rush</td></tr></table>', '<table>'],
      'a quotation': ['<blockquote>rush</blockquote>', '<blockquote>'],
    } satisfies Record<string, [string, string]>)) {
      expect(failure(failed(body), new RegExp(`"Chatting".*${reason}`)), name).toBeInstanceOf(ReadError)
    }
    // "a list in an unclosed paragraph" was an error too. Here pages are read as a browser reads them:
    // the paragraph ends where the list starts, so the list stays with the words that explain it.
    expect(stepsOf('<p>Contact your GP if<ul><li>is quiet</ul>')).toEqual(['Contact your GP if is quiet'])
  })
})

describe('HseActivitiesReaderTest', () => {
  /** The steps of each activity of a made-up page. */
  const read = (body: string, ...take: string[]) => {
    const found = readPage(hseActivities(picks(...take)), hsePage(body)).activities
    expect(new Set(found.map(({ title }) => title)).size).toBe(found.length)
    return Object.fromEntries(found.map(({ title, steps }) => [title, steps]))
  }

  test('test_only_the_list_of_a_dont_label_is_marked', () => {
    const dont = DONT + bullets('rush', 'shout')
    const marked = ["Don't: rush", "Don't: shout"]
    const cases: Record<string, [string, string[]]> = {
      "Do after Don't": [dont + DO + bullets('hum'), [...marked, 'hum']],
      "plain list after Don't": [dont + bullets('clap'), [...marked, 'clap']],
      "text and a list after Don't": [`${dont}<p>Try:</p>${bullets('clap')}`, [...marked, 'Try: clap']],
      "Do and a plain list after Don't": [dont + DO + bullets('hum') + bullets('clap'), [...marked, 'hum', 'clap']],
      'two pairs': [
        DO + bullets('hum') + dont + DO + bullets('sing') + DONT + bullets('push'),
        ['hum', ...marked, 'sing', "Don't: push"],
      ],
      'each list in its own box': [
        `<div><div>${DONT}</div><div>${bullets('rush')}</div></div><div>${DO}${bullets('hum')}</div>`,
        ["Don't: rush", 'hum'],
      ],
      "a list inside the Don't list": [`${DONT}<ul><li>rush</li><ul><li>shout</li></ul></ul>`, marked],
      'Do not': [DONT.replace("Don't", 'Do not') + bullets('rush'), ["Don't: rush"]],
      'curly Don’t': [DONT.replace("Don't", 'Don’t') + bullets('rush'), ["Don't: rush"]],
    }
    for (const [name, [body, expected]] of Object.entries(cases)) {
      expect(read(`<h2>Chatting</h2>${body}`, 'Chatting'), name).toEqual({ Chatting: expected })
      const expander = `<details><summary>Chatting</summary>${body}</details>`
      expect(read(`<h2>Ideas</h2>${expander}`, 'Ideas > Chatting'), name).toEqual({ Chatting: expected })
    }
  })

  test('test_a_label_without_a_clear_list_is_an_error', () => {
    for (const [name, body] of Object.entries({
      'text instead of a list': `${DONT}<p>rush</p>`,
      nothing: `${DONT}<h2>Next</h2><p>Hum.</p>`,
      'nothing at the end of the page': `<p>Hum.</p>${DONT}`,
      'nothing in an expander': `<details><summary>One</summary><p>Hum.</p>${DONT}</details>`,
      'both labels before both lists': DO + DONT + bullets('hum') + bullets('rush'),
      'unknown label': DO.replace('Do<', 'Avoid<') + bullets('rush'),
    })) {
      const take = name.includes('expander') ? ['Chatting', 'Chatting > One'] : ['Chatting']
      failure(() => read(`<h2>Chatting</h2><p>Sing.</p>${body}`, ...take), 'label')
    }
  })

  test('test_nothing_under_a_concerns_heading_is_an_activity', () => {
    const signs = `<p>Is very quiet.</p>${bullets('never looks up')}`
    const subheading = `<h3>Signs to look for</h3>${signs}`
    const expander = `<details><summary>Signs to look for</summary>${signs}</details>`
    const innerH2 = `<details><summary>More</summary><h2>Signs to look for</h2>${signs}</details>`
    for (const title of ['Worries', 'If something seems wrong', 'Going backwards', 'A quiet child']) {
      for (const [name, body] of Object.entries({
        subheading: `<h2>${title}</h2>${subheading}`,
        expander: `<h2>${title}</h2>${expander}`,
        'both, and text after': `<h2>${title}</h2><p>Hello.</p>${subheading}${expander}${signs}`,
        'h2 inside an expander': `<h2>${title}</h2>${innerH2}${signs}`,
        'expander under an h3': `<h2>Help</h2><h3>${title}</h3>${expander}${signs}`,
        'expander with the title':
          `<h2>Help</h2><details><summary>${title}</summary><h2>Signs to look for</h2>${signs}${subheading}</details>`,
        'labels without a list': `<h2>${title}</h2>${subheading}${DONT}<p>wait</p>`,
      })) {
        const where = `${title}, ${name}`
        const text = hsePage(`<h2>Before</h2><p>Hum.</p>${body}<h2>After</h2><h3>Clapping</h3><p>Clap.</p>`)
        const take = picks('Before', 'After > Clapping')
        const { activities, unlisted } = readPage(hseActivities(take), text)
        expect(activities.map(({ title, steps }) => [title, steps]), where).toEqual([['Before', ['Hum.']], ['Clapping', ['Clap.']]])
        expect(unlisted, where).not.toEqual([])
        expect(unlisted.every((section) => section.name.includes(title)), where).toBe(true)
        const left = body.includes('<h2>Help') ? 'Help' : title
        expect(readPage(hseActivities(take, picks(left)), text).unlisted, where).toEqual([])
      }
    }
  })

  test('test_a_warning_in_a_chosen_section_keeps_its_introduction', () => {
    const warning = `<p>Contact a doctor if your child:</p>${bullets('never hums back', 'is quiet')}`
    expect(read(`<h2>Chatting</h2><p>Hum.</p>${warning}`, 'Chatting')).toEqual({
      Chatting: ['Hum.', 'Contact a doctor if your child: never hums back; is quiet'],
    })
  })

  test('test_an_odd_layout_in_a_section_that_is_not_chosen_is_no_error', () => {
    for (const odd of ['<table><tr><td>x</td></tr></table>', DONT, '<p>Try:</p>', 'loose', '<ul>x</ul>']) {
      expect(read(`${odd}<h2>Chatting</h2><p>Hum.</p><h2>Other</h2>${odd}`, 'Chatting'), odd).toEqual({ Chatting: ['Hum.'] })
    }
  })

  test('test_leaving_a_section_does_not_hide_new_ones_beside_a_chosen_one', () => {
    const games = '<h2>Games</h2><p>Some games.</p><h3>Box</h3><p>Hide.</p>'
    const reader = hseActivities(picks('Games > Box'), picks('Games'))
    expect(readPage(reader, hsePage(games)).unlisted).toEqual([])
    expect(readPage(reader, hsePage(`${games}<h3>Bag</h3><p>Guess.</p>`)).unlisted).toEqual([
      { name: 'Games > Bag', entry: `"${fingerprint('Games > Bag')}"` },
    ])
  })
})

describe('HseMilestonesReaderTest', () => {
  const LIST = '<p>Your baby may:</p><ul><li>wave 2 months Wiggl</li></ul>'
  /** The page for 2 months with its first milestone list replaced. */
  const read = (replacement = LIST, options: Partial<HseMilestones> = {}) =>
    readPage(hseMilestones([2], options), milestonesPage(['2 months']).replace(LIST, replacement))
  const titles = (replacement: string, options?: Partial<HseMilestones>) =>
    read(replacement, options).milestones.filter(({ area }) => area === 'movement').map(({ title }) => title)
  const unknown = 'not known to be about'

  test('test_known_introductions_are_accepted', () => {
    const openings = [fingerprint('watch how')]
    for (const intro of ['Your baby:', 'They may also:', 'They might be able to:', 'Watch how your child:']) {
      const { milestones } = read(`<p>${intro}</p>${bullets('roll')}`, { openings })
      expect(milestones.map(({ title, description }) => [title, description])).toContainEqual(['Roll', `Up to 2 months. ${intro}`])
    }
    expect(titles(bullets('roll'))).toEqual(['Roll'])
    for (const sentence of ['Your baby will roll.', 'They’ll roll.', 'Watch how your baby can roll.']) {
      expect(titles(`<p>${sentence}</p>`, { openings })).toEqual([sentence])
    }
  })

  test('test_unknown_wording_is_named_with_the_code_that_would_accept_it', () => {
    for (const text of [`<p>Watch them:</p>${bullets('roll')}`, '<p>Some babies roll.</p>']) {
      const { message } = failure(() => read(text), /add "[0-9a-f]+" to intros/)
      const code = /add "([0-9a-f]+)"/.exec(message)![1]!
      expect(titles(text, { intros: [code] }), text).toHaveLength(1)
    }
  })

  test('test_words_before_an_introduction_are_accepted_only_when_listed', () => {
    const openings = ['watch how', 'watch how closely', 'from week # on'].map(fingerprint)
    expect(titles(`<p>Watch how closely your baby:</p>${bullets('roll')}`, { openings })).toEqual(['Roll'])
    expect(titles('<p>From week 6 on they can roll.</p>', { openings })).toEqual(['From week 6 on they can roll.'])
    for (const text of [`<p>Watch how your baby:</p>${bullets('roll')}`, '<p>From week 6 on they can roll.</p>']) {
      failure(() => read(text), unknown)
    }
  })

  test('test_the_listed_milestone_pages_accept_an_age_range_in_months_before_a_milestone', () => {
    const pages = SITES.flatMap((site) => site.pages).filter((page) => page.kind === 'hse-milestones')
    expect(pages).toHaveLength(4)
    const sentence = 'Between 3 and 5 months your baby may hum.'
    const intro = `<p>Between 3 and 5 months your baby may:</p>${bullets('hum')}`
    for (const { url, openings = [] } of pages) {
      expect(titles(`<p>${sentence}</p>`, { openings }), url).toEqual([sentence])
      expect(titles(intro, { openings }), url).toEqual(['Hum'])
    }
  })

  test('test_a_pages_own_wording_is_accepted_only_when_its_code_is_listed', () => {
    const intro = `<p>Your toddler may be able to wave a:</p>${bullets('spoon')}`
    const sentence = '<p>Your child’s humming will get louder.</p>'
    const options = {
      intros: [fingerprint('your baby may be able to wave a:')],
      subjects: [fingerprint("your baby's humming")],
    }
    expect(titles(intro, options)).toEqual(['Spoon'])
    expect(titles(sentence, options)).toEqual(['Your child’s humming will get louder.'])
    for (const text of [intro, sentence]) failure(() => read(text), unknown)
  })

  test('test_an_age_is_only_a_heading_of_a_listed_form', () => {
    const text = milestonesPage(['2 months']).replace('Up to 2 months', 'Worried at 2 months')
    failure(() => readPage(hseMilestones([2]), text), 'at 2 months')
    const { milestones } = readPage(hseMilestones([12]), milestonesPage(['1 years']))
    expect(new Set(milestones.map(({ by }) => by))).toEqual(new Set([12]))
  })

  test('test_anything_else_is_an_error', () => {
    for (const text of [
      `<p>Ring the nurse if your baby:</p>${bullets('is floppy')}`, // unknown introduction
      `<p>Your baby may not:</p>${bullets('roll')}`, // negative introduction
      `<p>Ring the nurse if</p>${bullets('is floppy')}`, // introduction without a colon
      `<p><a>Read on to find if your baby:</a></p>${bullets('is floppy')}`, // introduction in a link
      '<p>Some babies are floppy.</p>', // unknown sentence
      '<p>Your baby can’t roll.</p>', // negative sentence
      `<p>Your baby:</p>${bullets('doesn’t roll')}`, // warning sign
      `<p>Your baby may:</p>${bullets('contact your GP')}`, // advice in a list
      DONT + bullets('rush'), // label
      '<table><tr><td>roll</td></tr></table>', // table
    ]) {
      failure(() => read(LIST + text), 'Up to 2 months > Wiggling')
    }
  })

  test('test_advice_ends_the_age', () => {
    const advice = `<p>Contact your GP if your baby:</p>${bullets('is floppy')}`
    failure(() => read(LIST + advice), 'language at 2 months')
    const text = milestonesPage(['2 months']).replace('<p>Read on', `${advice}${LIST}<p>Read on`)
    expect(readPage(hseMilestones([2]), text).milestones).toHaveLength(4)
  })

  test('test_an_area_heading_below_medical_advice_is_not_read', () => {
    const text = milestonesPage(['2 months']).replace(
      '<p>Contact your GP',
      `<h3>Wiggling</h3>${bullets('is floppy')}<p>Contact your GP`,
    )
    const { milestones, unlisted } = readPage(hseMilestones([2]), text)
    expect([milestones.length, unlisted]).toEqual([4, []])
    expect(milestones.map(({ title }) => title)).not.toContain('Is floppy')
  })

  test('test_a_new_section_is_named', () => {
    expect(read().unlisted).toEqual([])
    const more = `${LIST}<h3>Naps</h3><p>Dozing.</p>`
    const { milestones, unlisted } = read(more)
    expect([milestones.length, unlisted]).toEqual([4, [{ name: 'Up to 2 months > Naps', entry: `"${fingerprint('Naps')}"` }]])
    expect(read(more, { leave: picks(MEDICAL, 'Naps') }).unlisted).toEqual([])
  })
})

describe('CdcReaderTest', () => {
  const SOCIAL = '<ul><li>Made-up social</li></ul>'
  const SECTION = `${CDC_TITLE} > Made-up social milestones`
  const read = (text: string, leave: CodePick[] = []) => readPage(cdcChecklist({ leave }), text)
  /** The page read with `more` after its first list of social milestones. */
  const underSocial = (more: string) => {
    const { milestones, leftOut } = read(CDC_PAGE.replace(SOCIAL, SOCIAL + more))
    return [
      milestones.filter(({ area }) => area === 'social').map(({ title }) => title),
      leftOut.filter(({ section }) => section === SECTION).map(({ text }) => text),
    ] as const
  }
  const tips = (old: string, changed: string) => read(CDC_PAGE.replace(old, changed)).activities[0]!.steps

  test('test_four_areas_and_the_tips', () => {
    const { milestones, activities, unlisted } = read(CDC_PAGE)
    expect(unlisted.map(({ name }) => name)).toEqual([`${CDC_TITLE} > Elsewhere`])
    expect(read(CDC_PAGE, picks('elsewhere')).unlisted).toEqual([])
    expect(milestones.map(({ area, by }) => [area, by])).toEqual([['social', 6], ['language', 6], ['cognitive', 6], ['movement', 6]])
    expect(activities[0]!.steps).toEqual(['Made-up tip one.', 'Made-up tip two.'])
    expect(activities[0]!.title).toBe(CDC_TIPS)
    expect(activities[0]!.age_months).toEqual({ from: 6, to: 8 })
  })

  test('test_one_entry_names_the_tips_of_every_age', () => {
    expect(read(CDC_PAGE.replace(CDC_TIPS, 'Fun for a 18-Month-Old')).activities[0]!.title).toBe('Fun for a 18-Month-Old')
  })

  test('test_every_block_under_a_milestone_heading_is_read', () => {
    const more =
      '<p>Your baby may also:</p><ul><li>clap</li></ul>' +
      '<p>Your baby will hum.</p>' +
      '<div><p>They can:</p></div><ol><li>point</li></ol>'
    expect(underSocial(more)).toEqual([['Made-up social', 'Clap', 'Your baby will hum.', 'Point'], []])
  })

  test('test_what_cannot_be_read_is_left_out_and_said', () => {
    const again = '<p>Your baby may:</p><ul><li>clap</li></ul>'
    for (const [name, [more, left]] of Object.entries({
      'unknown introduction': [
        '<p>Ask a helper if your baby:</p><ul><li>is quiet</li></ul>',
        ['Ask a helper if your baby: is quiet'],
      ],
      'unknown sentence': ['<p>Some babies hum.</p>', ['Some babies hum.']],
      'only a link': ['<p><a href="/x">A film</a></p>', ['A film']],
      'a link worded like a milestone': ['<p><a href="/x">They will sing</a></p>', ['They will sing']],
      "a Don't list and a plain list after it": [DONT + bullets('rush') + bullets('shout'), ["Don't: rush", 'shout']],
    } satisfies Record<string, [string, string[]]>)) {
      expect(underSocial(more + again), name).toEqual([['Made-up social', 'Clap'], left])
    }
  })

  test('test_nothing_from_medical_advice_on_is_read', () => {
    const advice =
      '<p>Contact a doctor if your baby:</p><ul><li>is floppy</li></ul><p>Your baby may:</p><ul><li>clap</li></ul>'
    expect(underSocial(advice)).toEqual([
      ['Made-up social'],
      ['Contact a doctor if your baby: is floppy', 'Your baby may: clap'],
    ])
  })

  test('test_a_warning_sign_or_an_odd_layout_in_a_later_block_is_an_error', () => {
    for (const more of [
      '<p>Your baby may:</p><ul><li>Doesn’t smile</li></ul>', // warning sign
      '<table><tr><td>clap</td></tr></table>', // table
    ]) {
      failure(() => underSocial(more), 'Made-up social milestones')
    }
  })

  test('test_what_is_skipped_under_a_milestone_heading_is_said', () => {
    for (const [name, [more, left]] of Object.entries({
      aside: ['<aside><h2>Boxed</h2><p>Made-up aside.</p></aside>', ['Boxed Made-up aside.']],
      nav: ['<nav><ul><li>Made-up way on</li></ul></nav>', ['Made-up way on']],
      'figure and caption': [
        '<figure><img src="x" alt="Made-up picture"><figcaption>Made-up caption</figcaption></figure>',
        ['Made-up caption (picture: Made-up picture)'],
      ],
      'figure without words': ['<figure><img src="x"></figure>', ['(a <figure> with no text)']],
      'in a box': ['<div><aside>Made-up aside.</aside></div>', ['Made-up aside.']],
      'inside a list': [
        '<ul><li>clap</li><figure><figcaption>Made-up caption</figcaption></figure></ul>',
        ['Made-up caption'],
      ],
    } satisfies Record<string, [string, string[]]>)) {
      const [titles, said] = underSocial(more)
      expect(said, name).toEqual(left)
      expect(titles, name).not.toContain('Made-up caption')
    }
  })

  test('test_what_is_skipped_below_a_milestone_heading_is_said', () => {
    const aside = '<aside>Made-up aside.</aside>'
    const figure = '<figure><img src="x" alt="Made-up picture"><figcaption>Made-up caption</figcaption></figure>'
    const caption = 'Made-up caption (picture: Made-up picture)'
    for (const [name, [more, below, text, isNew]] of Object.entries({
      'smaller heading': [`<h3>Extra</h3>${aside}`, 'Extra', 'Made-up aside.', false],
      expander: [`<details><summary>More</summary>${figure}</details>`, 'More', caption, false],
      'two levels down': [`<h3>Extra</h3><h4>Deeper</h4>${aside}`, 'Extra > Deeper', 'Made-up aside.', false],
      'beside ordinary text': [`<h3>Extra</h3><p>Made-up words.</p>${aside}`, 'Extra', 'Made-up aside.', true],
      'nested below': ['<h3>Extra</h3><p><figure><img></figure></p>', 'Extra', '(a <figure> with no text)', false],
    } satisfies Record<string, [string, string, string, boolean]>)) {
      const page = CDC_PAGE.replace(SOCIAL, SOCIAL + more)
      const section = `${SECTION} > ${below}`
      const found = read(page)
      expect(found.leftOut, name).toContainEqual({ section, text })
      expect(found.unlisted.some((entry) => entry.name === section), name).toBe(isNew)

      const parts = ['Made-up social milestones', ...below.split(' > ')].map(shape)
      const { leftOut, unlisted } = read(page, picks(parts.join(' > ')))
      expect([...leftOut.map((entry) => entry.section), ...unlisted.map((entry) => entry.name)], name).not.toContain(section)
    }
  })

  test('test_what_is_skipped_inside_another_element_or_a_list_entry_is_said', () => {
    const picture = '<figure><img src="x" alt="Made-up picture"></figure>'
    const seen = '(picture: Made-up picture)'
    const captioned = '<figure><figcaption>Made-up caption</figcaption></figure>'
    const hum = 'Your baby will hum.'
    for (const [name, [more, titles, left]] of Object.entries({
      'in a link': [`<a href='/x'>${picture}</a>`, [], [seen]],
      'in a paragraph without text': ['<p><figure><img></figure></p>', [], ['(a <figure> with no text)']],
      'caption in a paragraph': [`<p>${captioned}</p>`, [], ['Made-up caption']],
      'in a paragraph with text': [`<p>${hum}${picture}</p>`, [hum], [seen]],
      'in a list entry': [`<ul><li>clap${picture}</li></ul>`, ['Clap'], [seen]],
      'caption in a list entry': [`<ul><li>clap${captioned}</li></ul>`, ['Clap'], ['Made-up caption']],
      'deep in a list entry': [
        '<ul><li><div><span>clap</span><aside>Made-up aside.</aside></div></li></ul>',
        ['Clap'],
        ['Made-up aside.'],
      ],
      'a whole list entry': [`<ul><li>${picture}</li><li>clap</li></ul>`, ['Clap'], [seen]],
    } satisfies Record<string, [string, string[], string[]]>)) {
      expect(underSocial(more), name).toEqual([['Made-up social', ...titles], left])
    }
  })

  test('test_scripts_and_what_is_skipped_elsewhere_are_not_said', () => {
    expect(underSocial('<script>var x;</script><style>p {}</style>')[1]).toEqual([])
    const { leftOut } = read(CDC_PAGE.replace('<h2>Elsewhere</h2>', '<h2>Elsewhere</h2><aside>Made-up aside.</aside>'))
    expect(leftOut.map(({ text }) => text)).not.toContain('Made-up aside.')
  })

  test('test_a_missing_part_is_an_error', () => {
    for (const gone of ['cognitive milestones', CDC_TIPS]) {
      const { unlisted } = failure(() => read(CDC_PAGE.replaceAll(gone, 'Other')))
      expect(unlisted.map(({ name }) => name).join(' '), gone).toContain('Other')
    }
  })

  test('test_tips_with_an_introduced_list_stay_whole', () => {
    const more = '<p>Ask the doctor if your baby:</p><ul><li>is quiet</li><li>is floppy</li></ul>'
    expect(tips('<h2>Elsewhere', `${more}<h2>Elsewhere`)).toEqual([
      'Made-up tip one.', 'Made-up tip two.', 'Ask the doctor if your baby: is quiet; is floppy',
    ])
  })

  test('test_tips_below_another_heading_or_with_another_title_are_not_used', () => {
    for (const [old, changed] of [
      [`<h2>${CDC_TIPS}`, `<h2>Worries</h2><h3>${CDC_TIPS}`],
      [CDC_TIPS, 'Fun things if worried'],
    ] as const) {
      failure(() => tips(old, changed), 'sections of tips')
    }
  })

  test('test_only_a_list_that_is_about_milestones_is_read', () => {
    expect(read(CDC_PAGE.replace(SOCIAL, `<p>Your baby may:</p>${SOCIAL}`)).milestones[0]!.title).toBe('Made-up social')
    for (const changed of [
      `<p>Ask the doctor if your baby:</p>${SOCIAL}`, // unknown introduction
      '<ul><li>Doesn’t smile</li></ul>', // warning sign
      '', // nothing
    ]) {
      failure(() => read(CDC_PAGE.replace(SOCIAL, changed)), 'Made-up social milestones')
    }
    const twice = `<h2>Further social milestones</h2>${SOCIAL}<h2>Elsewhere`
    failure(() => read(CDC_PAGE.replace('<h2>Elsewhere', twice)), 'more than one section of social')
  })
})

describe('FetcherTest', () => {
  const URL_ = 'https://health.example/milestones/'
  const ROBOTS = 'https://health.example/robots.txt'
  const robots = (text: string) => answer(200, { 'Content-Type': 'text/plain' }, text)
  /** What this ends with. */
  const refusal = (page: Promise<string>) => page.then(() => expect.unreachable('It was fetched.'), (error: unknown) => error as Error)

  test('test_robots_rules_are_obeyed', async () => {
    const { fetcher, asked } = fakeWeb({ [ROBOTS]: robots('User-agent: *\nDisallow: /milestones/\n') })
    const error = await refusal(fetcher.page(URL_))
    expect(error).toBeInstanceOf(SiteRefused)
    expect(error.message).toMatch(/robots.txt disallows/)
    expect(asked).toEqual([ROBOTS])
  })

  test('test_requests_are_spaced_out', async () => {
    const { fetcher, pauses } = fakeWeb({ [ROBOTS]: robots('User-agent: *\nCrawl-delay: 20\n') })
    await fetcher.page(MILESTONES_URL)
    await fetcher.page(ACTIVITIES_URL)
    expect(pauses).toEqual([20, 20])
  })

  test('test_a_refused_site_is_not_asked_again', async () => {
    for (const status of [401, 403, 429]) {
      const { fetcher, asked } = fakeWeb({ [URL_]: status })
      for (const url of [URL_, ACTIVITIES_URL]) {
        const error = await refusal(fetcher.page(url))
        expect(error).toBeInstanceOf(SiteRefused)
        expect(error.message).toContain(`HTTP ${status}`)
      }
      expect(asked).toEqual([ROBOTS, URL_])
    }
  })

  test('test_unknown_rules_mean_no_page_is_fetched', async () => {
    const { fetcher, asked } = fakeWeb({ [ROBOTS]: 503 })
    const error = await refusal(fetcher.page(URL_))
    expect(error).toBeInstanceOf(FetchError)
    expect(error.message).toContain('rules are unknown')
    expect(asked).toEqual([ROBOTS])
  })

  test('test_redirects_stay_on_the_site', async () => {
    const away = fakeWeb({ [URL_]: answer(301, { Location: 'https://elsewhere.example/' }) })
    const error = await refusal(away.fetcher.page(URL_))
    expect(error).toBeInstanceOf(FetchError)
    expect(error.message).toContain('not followed')
    expect(away.asked).not.toContain('https://elsewhere.example/')
    const within = fakeWeb({ [URL_]: answer(301, { Location: '/activities/' }) })
    expect(await within.fetcher.page(URL_)).toContain('Spoon in a tin')
  })

  test('test_the_client_name_is_generic_and_is_sent', async () => {
    expect(CLIENT_NAME).toBe('content-updater/1.0')
    const request = vi.fn<(url: string, options: RequestInit) => Promise<Response>>(() => Promise.resolve(new Response('')))
    vi.stubGlobal('fetch', request)
    await send(URL_)
    expect(request).toHaveBeenCalledOnce()
    expect(request.mock.calls[0]![1].headers).toEqual({ 'User-Agent': CLIENT_NAME })
  })
})

describe('SourceListTest', () => {
  const file = path.join(web, 'update/sources.ts')
  const entries = SITES.flatMap((site) => site.pages)
  const LABEL = /^((talking|social), \d+-\d+ months, (part|aside) \d+|warning signs)$/
  const CODE = /^[0-9a-f]{12}$/

  test('test_the_nhs_comes_first_cdc_is_not_fetched_and_every_address_is_https', () => {
    expect(SITES.map(({ key }) => key)).toEqual(['nhs', 'medlineplus', 'hse'])
    expect(new Set(SITES.map(({ key }) => key)).size).toBe(SITES.length)
    for (const { url } of entries) expect(url.startsWith('https://'), url).toBe(true)
  })

  test('test_every_chosen_section_is_listed_once', () => {
    let count = 0
    for (const entry of entries) {
      if (entry.kind !== 'hse-activities' && entry.kind !== 'nhs') continue
      count += 1
      const [codes, left] =
        entry.kind === 'nhs'
          ? [entry.take.map(nhsCode), (entry.leave ?? []).map(nhsCode)]
          : [entry.take.map(({ code }) => code), (entry.leave ?? []).map(({ code }) => code)]
      expect(codes, entry.url).not.toEqual([])
      expect(new Set(codes).size, entry.url).toBe(codes.length)
      expect(codes.filter((code) => left.includes(code)), entry.url).toEqual([])
    }
    expect(count).toBe(9)
  })

  // Codes cannot be proofread, so tests/fixtures/hse-codes.json records them.
  test('test_no_recorded_hse_code_is_lost', () => {
    const text = readFileSync(path.join(web, 'tests/fixtures/hse-codes.json'), 'utf8')
    const recorded = JSON.parse(text) as Record<string, Record<string, string[]>>
    expect(Object.keys(recorded)).toHaveLength(10)
    const lost: string[] = []
    for (const [url, lists] of Object.entries(recorded)) {
      const entry = new Map<string, unknown>(Object.entries(entries.find((page) => page.url === url) ?? {}))
      for (const [name, codes] of Object.entries(lists)) {
        const value = entry.get(name === 'age_headings' ? 'ageHeadings' : name) ?? []
        const listed = Array.isArray(value)
          ? (value as (string | CodePick)[]).map((pick) => (typeof pick === 'string' ? pick : pick.code))
          : Object.keys(value)
        lost.push(...codes.filter((code) => !listed.includes(code)).map((code) => `${code} from ${name} of ${url}`))
      }
    }
    expect(lost).toEqual([])
    const milestones = Object.values(recorded).filter((lists) => 'openings' in lists)
    expect(milestones).toHaveLength(4)
    for (const { openings } of milestones) expect(openings).toContain('09d6ac12c081')
  })

  test('test_every_chosen_nhs_section_has_its_ages', () => {
    const nhs = entries.filter((entry) => entry.kind === 'nhs')
    expect(nhs).toHaveLength(3)
    for (const { heading, ages } of nhs.flatMap(({ take }) => take)) expect(ages![0], heading).toBeLessThanOrEqual(ages![1])
  })

  test('test_the_source_list_is_plain_text_in_short_lines_without_dates', () => {
    const text = readFileSync(file, 'utf8')
    expect(text).toMatch(/^[\n -~]*$/)
    for (const [index, line] of text.split('\n').entries()) {
      expect(line.length, `line ${index + 1}`).toBeLessThanOrEqual(100)
      expect(line, `line ${index + 1}`).not.toMatch(/\b20\d\d-\d\d-\d\d\b/)
    }
  })

  // Every text in it is an address, a name, a code, a label of ours, what a source's terms require to
  // be said, or a heading of the NHS, whose licence allows it.
  test('test_the_source_list_holds_no_wording_of_a_source', () => {
    const ours = [
      CODE,
      /^https:\/\/[\w./-]+$/,
      /^[a-z0-9/.-]*$/, // a key, an area, or a piece of an address
      LABEL,
      /^NHS website$/,
      /^MedlinePlus, National Library of Medicine$/,
      /^Source: MedlinePlus, National Library of Medicine$/,
      /^Information from the NHS website, as at \{DDMMYY\}$/,
      /^Information from the NHS website is licensed under the Open Government Licence v3\.0$/,
      /^Written for people who live in England\.$/,
      /^HSE, Health Service Executive \(Ireland\)$/,
    ]
    const headings = new Set(
      entries.flatMap((entry) => (entry.kind === 'nhs' ? [...entry.take, ...(entry.leave ?? [])] : [])).map(({ heading }) => heading),
    )
    const strings: string[] = []
    const visit = (node: ts.Node) => {
      if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) strings.push(node.text)
      ts.forEachChild(node, visit)
    }
    visit(ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest))
    expect(strings.length).toBeGreaterThan(200)
    for (const words of strings) {
      expect(headings.has(words) || ours.some((form) => form.test(words)), words).toBe(true)
    }
    // Only this form, so that nobody labels a section with its heading.
    for (const entry of entries) {
      if (entry.kind === 'nhs') continue
      for (const field of ['take', 'tips', 'leave'] as const) {
        const listed = new Map<string, unknown>(Object.entries(entry)).get(field) as CodePick[] | undefined
        for (const { label, code } of listed ?? []) {
          expect(label).toMatch(LABEL)
          expect(code).toMatch(CODE)
        }
      }
    }
  })
})
