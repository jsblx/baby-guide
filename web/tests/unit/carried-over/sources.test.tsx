// @vitest-environment jsdom
import { describe, expect, test } from 'vitest'
import { contentDir, loadContent } from '../../../server/content.ts'
import type { Content } from '../../../shared/content.ts'
import { nhsCode } from '../../../update/readers/nhs.ts'
import { readPage } from '../../../update/readers/index.ts'
import { ReadError } from '../../../update/readers/types.ts'
import { update } from '../../../update/run.ts'
import { NHS, SITES } from '../../../update/sources.ts'
import { milestone, note } from '../open-page.tsx'
import { TODAY } from '../test-app.ts'
import { fakeWeb, HSE_SITE, medline, MEDLINE_PAGE, MEDLINE_SITE, MEDLINE_URL, nhs, NHS_SITE, NHS_URL, nhsPage } from '../update-pages.ts'
import { attributes, fetchedOn, hrefs, linkNamed, only, openCase, outside, under, type Case } from './support.tsx'

// Content from named sources: the NHS and MedlinePlus readers, and what each screen says about where
// its text comes from. Every page here is made up; nothing touches the network.

const DAY = '2025-03-14'

/** The message of the ReadError that this ends with. */
function failure(read: () => unknown): string {
  try {
    read()
  } catch (error) {
    expect(error).toBeInstanceOf(ReadError)
    return (error as ReadError).message
  }
  throw new Error('It was read.')
}

describe('NhsReaderTest', () => {
  test('test_text_is_kept_as_it_is_with_the_age_the_page_gives', () => {
    const found = readPage(nhs(), nhsPage())
    const items = Object.fromEntries(found.activities.map((item) => [item.title, item]))
    const humming = items['Humming from 4 months']!
    expect(humming.steps).toEqual(['Hum along:', 'quietly', 'loudly'])
    expect([humming.age_months, humming.age_label]).toEqual([{ from: 4, to: 36 }, 'Humming from 4 months'])
    expect(items['Tummy games']!.age_label).toBe('For babies (the page gives no age in months)')
    const video = items['Video: clapping (6 to 30 months)']!
    expect([video.steps, video.video_url, video.age_label]).toEqual([['A made-up helper claps.'], NHS_URL, '6 to 30 months'])
    expect(humming).not.toHaveProperty('video_url')
    expect(found.unlisted).toEqual([])
    expect(JSON.stringify(found.activities)).not.toContain('warning')
  })

  test('test_a_new_section_or_video_is_named_and_not_used', () => {
    const more =
      '<section><h2>Spoons</h2><p>Tap.</p></section><section><div class="app-brightcove-video">' +
      '<h2>Video: tapping</h2><p>Taps.</p></div></section>'
    const found = readPage(nhs(), nhsPage(more))
    expect(new Set(found.unlisted.map(({ name }) => name))).toEqual(new Set(['Spoons', 'Video: tapping']))
    expect(JSON.stringify(found.activities)).not.toContain('Tap')
  })

  test('test_a_missing_or_unreadable_part_is_an_error', () => {
    for (const page of [
      nhsPage().replace('Tummy games', 'Other games'), // section gone
      nhsPage().replaceAll('app-brightcove-video', 'other'), // video gone
      nhsPage().replace('<p>Lie down together.</p>', '<table><tr><td>x</td></tr></table>'), // odd layout
      '<html><body><h1>New</h1></body></html>', // no article
    ]) {
      failure(() => readPage(nhs(), page))
    }
  })

  test('test_a_chosen_heading_that_is_missing_or_there_twice_is_named', () => {
    const twice = '<section><h2>Tummy games</h2><p>Again.</p></section>'
    const video = '<section><div class="app-brightcove-video"><h2>Tummy games</h2><p>x</p></div></section>'
    for (const [name, page, reason] of [
      ['missing', nhsPage().replace('Tummy games', 'Other games'), 'section "Tummy games" is missing'],
      ['twice', nhsPage(twice), 'section "Tummy games" is there more than once'],
      [
        'only as a video',
        nhsPage(video).replace('<h2>Tummy games</h2><p>Lie', '<h2>Other</h2><p>Lie'),
        'section "Tummy games" is missing',
      ],
      ['video missing', nhsPage().replace('Video: clapping', 'Video: tapping'), 'video "Video: clapping (6 to 30 months)" is missing'],
    ] as const) {
      expect(failure(() => readPage(nhs(), page)), name).toContain(reason)
    }
  })

  test('test_case_spaces_quotes_and_dashes_do_not_matter_but_words_do', () => {
    const reader = nhs({ take: [{ heading: 'Baby\'s "peek-a-boo" - a game', ages: [0, 12] }], leave: [] })
    const heading = 'BABY\u2019S  \u201cpeek\u2011a\u2011boo\u201d\u00a0\u2013\n a game'
    const page = `<h1>P</h1><article><h2>${heading}</h2><p>Hide.</p></article>`
    expect(readPage(reader, page).activities[0]!.steps).toEqual(['Hide.'])
    expect(failure(() => readPage(reader, page.replace('a game', 'one game')))).toMatch(/is missing/)
  })

  test('test_a_new_heading_is_reported_as_it_can_be_listed', async () => {
    const more =
      '<section><h2>Baby\u2019s spoons</h2><p>Tap.</p></section>' +
      '<section><div class="app-brightcove-video"><h2>Video: taps</h2><p>Taps.</p></div></section>'
    const said: string[] = []
    const app = await openCase()
    const site = { key: 'nhs', name: NHS.name, pages: [nhs()] }
    await update(app.dataDir, { sites: [site], fetcher: fakeWeb({ [NHS_URL]: nhsPage(more) }).fetcher, day: DAY, say: (line) => said.push(line) })
    // The rest is what every update says.
    expect(said.filter((line) => !/^(Fetching from|Got|Saved|Restart) /.test(line))).toEqual([
      `New on ${NHS_URL}, not used: Baby\u2019s spoons. Add it to web/update/sources.ts as { heading: "Baby's spoons" }.`,
      `New on ${NHS_URL}, not used: Video: taps. Add it to web/update/sources.ts as { heading: "Video: taps", video: true }.`,
    ])
    const leave = [{ heading: 'Toy warnings' }, { heading: "Baby's spoons" }, { heading: 'Video: taps', video: true }]
    expect(readPage(nhs({ leave }), nhsPage(more)).unlisted).toEqual([])
    expect(new Set(leave.map(nhsCode)).size).toBe(3)
  })

  test('test_a_video_gives_only_a_link', () => {
    const page = nhsPage().replace('<video></video>', '<video src="/v.mp4" poster="/p.jpg"></video>')
    const found = readPage(nhs(), page)
    expect(found.activities.flatMap((item) => item.video_url ?? [])).toEqual([NHS_URL])
    for (const unwanted of ['.mp4', '.jpg', 'Media last reviewed']) expect(JSON.stringify(found)).not.toContain(unwanted)
  })
})

describe('MedlineSummaryTest', () => {
  test('test_only_the_summary_is_kept_whole', () => {
    const { notes, ...rest } = readPage(medline, MEDLINE_PAGE)
    expect(notes).toHaveLength(1)
    expect(notes[0]!.title).toBe('Made-up development')
    expect(notes[0]!.body).toEqual(['Made-up areas:', ['Wiggling - a little', 'Chatter - a lot'], 'Made-up: babies differ.'])
    expect(JSON.stringify([notes, rest])).not.toContain('Copyrighted')
  })

  test('test_a_page_without_its_summary_is_an_error', () => {
    expect(failure(() => readPage(medline, MEDLINE_PAGE.replace('topic-summary', 'other')))).toMatch(/summary/)
  })
})

describe('FetchedSourcesTest', () => {
  const updated = async () => {
    const app = await openCase()
    const run = async (pages: Record<string, string> = {}) => {
      const sites = [NHS_SITE, MEDLINE_SITE, HSE_SITE]
      const ok = await update(app.dataDir, { sites, fetcher: fakeWeb(pages).fetcher, day: DAY, say: () => undefined })
      await app.restart()
      return ok
    }
    return { app, run, content: () => app.get<Content>('/api/content') }
  }

  test('test_one_command_brings_in_every_source_with_what_its_terms_ask', async () => {
    const { app, run, content } = await updated()
    expect(await run()).toBe(true)
    const { milestones, activities, notes } = await content()
    expect([milestones.length, activities.length, notes.length]).toEqual([8, 6, 1])
    const fromNhs = activities.find(({ id }) => id.startsWith('nhs-'))!
    expect(fromNhs.source.attribution).toBe('Information from the NHS website, as at 140325')
    expect(milestones[0]!.ageLabel).toBe('Up to 2 months')

    const ideas = await app.page('/ideas?age=all')
    for (const text of [
      'Information from the NHS website, as at 140325',
      'Information from the NHS website is licensed under the Open Government Licence v3.0.',
      'Written for people who live in England.',
      'Watch a video',
    ]) {
      expect(ideas.text).toContain(text)
    }
    expect(hrefs(ideas.body)).toContain('https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/')
    expect(hrefs(ideas.body)).toContain(NHS_URL)
    const page = await app.page('/milestones')
    for (const text of ['Made-up: babies differ.', 'Source: MedlinePlus, National Library of Medicine', 'Up to 4 months']) {
      expect(page.text).toContain(text)
    }
    expect(page.html).toContain('<li>Chatter - a lot</li>')
    expect(hrefs(page.body)).toContain(MEDLINE_URL)
    expect(page.text).not.toContain('Open Government Licence') // nothing from the NHS is on it
  })

  test('test_refreshing_again_does_not_double_anything_and_a_failure_keeps_each_part', async () => {
    const { run, content } = await updated()
    await run()
    const ids = async () => {
      const { activities, notes } = await content()
      return [...activities, ...notes].map(({ id }) => id).sort()
    }
    const before = await ids()
    expect(before.length).toBeGreaterThan(0)
    expect(await run()).toBe(true)
    expect(await ids()).toEqual(before)
    const changed = '<html><body>New</body></html>'
    expect(await run({ [NHS_URL]: changed, [MEDLINE_URL]: changed })).toBe(false)
    expect(await ids()).toEqual(before)
  })

  test('test_every_screen_lists_the_sources_of_what_it_shows', async () => {
    const { app, run, content } = await updated()
    await run()
    await app.settings({ birthDate: TODAY })
    const { milestones, activities, notes } = await content()
    const first = milestones[0]!
    const memory = { title: 'One', happenedOn: '2026-03-10', note: '', milestoneId: first.id }
    expect((await app.sendForm('POST', '/api/memories', memory)).status).toBe(200)
    const items = [...milestones, ...activities, ...notes]
    const withItems: string[] = []
    for (const address of [
      '/now', '/milestones', '/ideas?age=all', '/memories', '/memories/new', '/memories/1/edit', '/memories/1/delete', '/settings',
    ]) {
      const page = await app.page(address)
      expect(page.text.split('Sources on this page'), address).toHaveLength(2)
      const listed = under(page.body, 'Sources on this page')
      // It is the end of the page: everything else is before it.
      expect(only(page.body, 'main').lastElementChild, address).toBe(listed)
      listed.remove()
      // Everything from a source that is on the page is in its list.
      const titles = new Set([...page.body.querySelectorAll('main *')].map(({ textContent }) => textContent))
      const sources = items.filter(({ title }) => titles.has(title)).map(({ source }) => source)
      for (const source of sources) {
        expect(hrefs(listed), address).toContain(source.url)
        for (const words of [source.name, source.attribution, source.licence, source.note]) {
          expect(listed.textContent, address).toContain(words ?? '')
        }
      }
      if (sources.length) {
        withItems.push(address)
        expect(fetchedOn(listed, '2025-03-14', '14 March 2025'), address).toBe(true)
      }
    }
    expect(withItems).toEqual(['/now', '/milestones', '/ideas?age=all', '/memories', '/memories/new', '/memories/1/edit'])
    expect((await app.page('/settings')).text).toContain('Nothing on this page comes from a health source')
    const { body } = await app.page('/memories')
    const listed = under(body, 'Sources on this page')
    listed.remove()
    expect(hrefs(body)).toContain(first.source.url) // beside the linked milestone
    expect(hrefs(listed)).toContain(first.source.url)
  })
})

describe('MissingAndLinkedTest', () => {
  /** An activity is a milestone without an area, with steps. */
  const activity = (id: string, from: number, to: number, extra: object) => {
    const { area, ...item } = milestone(id, from, to, extra)
    expect(area).toBe('movement')
    return item
  }

  const expectLinks = async (app: Case, address: string) => {
    const page = await app.page(address)
    const { links } = loadContent(contentDir)
    expect(links.length).toBeGreaterThan(0)
    for (const { name, title, url } of links) {
      expect(attributes(linkNamed(page.body, `${name}: ${title}`)), address).toEqual(outside(url))
    }
    return { page, links }
  }

  test('test_before_anything_is_fetched_the_screens_say_so_and_show_no_sample', async () => {
    const app = await openCase()
    await app.born(5)
    for (const address of ['/now', '/milestones', '/ideas']) {
      const { text } = await app.page(address)
      expect(text, address).toContain('Nothing has been fetched from a health source yet')
      expect(text, address).not.toContain('Sample')
    }
  })

  test('test_with_only_what_the_repository_holds_the_four_screens_show_links_and_no_date', async () => {
    const app = await openCase()
    for (const born of [false, true]) {
      if (born) await app.born(5)
      for (const address of ['/now', '/milestones', '/memories', '/ideas']) {
        const { page, links } = await expectLinks(app, address)
        expect(page.html, address).not.toContain('<time')
        expect(page.text, address).toContain('Nothing has been fetched from a health source yet')
        for (const { reason } of links) expect(page.text, address).toContain(`${reason} Nothing is fetched from it.`)
      }
    }
  })

  test('test_now_says_when_its_ideas_have_no_video', async () => {
    const app = await openCase()
    const idea = activity('x', 3, 5, { steps: ['One'] })
    await app.use({ activities: [idea] })
    await app.born(4)
    expect((await app.page('/now')).text).toContain('link no video for what is shown here')
    await app.use({ activities: [idea, activity('y', 3, 5, { steps: ['Two'], video_url: 'https://example.org/v' })] })
    expect((await app.page('/now')).text).not.toContain('link no video')
  })

  test('test_link_only_sources_are_shown_as_links', async () => {
    const app = await openCase()
    for (const address of ['/now', '/milestones', '/ideas']) await expectLinks(app, address)
    const linked = loadContent(contentDir).links.map(({ url }) => new URL(url).host)
    const fetched = SITES.flatMap(({ pages }) => pages.map(({ url }) => new URL(url).host))
    for (const host of [
      'www.cdc.gov', 'www.who.int', 'www.unicef.org', 'www.zerotothree.org', 'www.healthychildren.org', 'caringforkids.cps.ca',
    ]) {
      expect(linked).toContain(host)
      expect(fetched).not.toContain(host)
    }
  })

  test('test_ages_without_content_are_named', async () => {
    const app = await openCase()
    await app.use({ milestones: [milestone('a', 0, 3), milestone('b', 6, 12)], activities: [activity('x', 3, 5, { steps: ['One'] })] })
    expect((await app.page('/milestones')).text).toContain('no milestone list for these ages: 4–5 months, 13–36 months.')
    const ideas = (await app.page('/ideas?age=4')).text
    expect(ideas).toContain('no ideas for these ages: 0–2 months, 6–36 months.')
    expect(ideas).toContain('link no video for what is shown here')
    await app.born(40)
    for (const address of ['/now', '/milestones']) {
      expect((await app.page(address)).text, address).toContain('This app is meant for birth to 3 years')
    }
  })

  test('test_the_sources_age_words_are_shown_instead_of_a_range', async () => {
    const app = await openCase()
    await app.use({ milestones: [milestone('a', 24, 36, { age_label: 'By 3 years' })] })
    await app.born(30)
    for (const address of ['/now', '/milestones']) {
      const { text } = await app.page(address)
      expect(text, address).toContain('By 3 years')
      expect(text, address).not.toContain('24–36 months')
    }
  })

  test('test_a_tick_on_a_milestone_that_has_gone_still_names_its_source', async () => {
    const app = await openCase()
    await app.use({ milestones: [milestone('a', 0, 3)] })
    await app.tick('a')
    await app.use({})
    const { body } = await app.page('/milestones')
    const listed = under(body, 'Sources on this page')
    listed.remove()
    expect(body.textContent).toContain('Title a')
    expect(hrefs(body)).toContain('https://example.org/a')
    expect(hrefs(listed)).toContain('https://example.org/a')
  })

  test('test_a_note_is_escaped', async () => {
    const app = await openCase()
    await app.use({ notes: [note('n', 0, 36, '<script>a()</script>', ['<b>'])] })
    const { html, text } = await app.page('/milestones')
    expect(text).toContain('<script>a()</script>') // it is there, as text
    expect(html).not.toContain('<script>a')
    expect(html).not.toContain('<b>')
    expect(document.querySelector('b')).toBeNull()
  })
})
