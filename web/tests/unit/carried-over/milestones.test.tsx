// @vitest-environment jsdom
import { beforeEach, describe, expect, test } from 'vitest'
import styles from '../../../app/screens/milestones/page.module.css'
import type { Content } from '../../../shared/content.ts'
import { milestoneAnchor } from '../../../shared/milestones.ts'
import { milestone, note, REASSURANCE, VERDICTS } from '../open-page.tsx'
import { TODAY } from '../test-app.ts'
import { fetchedOn, hrefs, linkNamed, only, openCase, type Case, type Shown } from './support.tsx'

const ITEMS = [
  milestone('c', 7, 9),
  milestone('a', 0, 3),
  milestone('b', 4, 6),
  milestone('b2', 4, 6, { description: 'Longer text' }),
]

let app: Case
let day: string

describe('MilestonesTest', () => {
  beforeEach(async () => {
    day = TODAY
    app = await openCase()
    await app.use({ milestones: ITEMS })
  })

  /** Ticks on a day of the test's own. */
  const tickOn = async (id: string, on: string) => {
    day = on
    const dated = await openCase({ today: () => day }, app.dataDir)
    return dated.tick(id)
  }
  const page = () => app.page('/milestones')
  const sections = ({ body }: Shown) => [...body.getElementsByClassName(styles.group!)]
  /** [ages, label, item ids] in page order. */
  const groups = async () =>
    sections(await page()).map((group) => {
      const label = group.getElementsByClassName(styles.state!)[0]?.textContent ?? ''
      const heading = only(group, 'h2').textContent
      return [
        heading.slice(0, heading.length - label.length).trim(),
        label,
        [...group.querySelectorAll('[id^="m-"]')].map(({ id }) => id.slice(2)),
      ]
    })
  /** The milestones with a button to untick them. */
  const ticked = async () =>
    [...(await page()).body.querySelectorAll('li[id^="m-"]')]
      .filter((item) => only(item, 'button').textContent === 'Untick')
      .map(({ id }) => id.slice(2))
  /** The content after its source reworded one milestone, which changes its id. */
  const reword = (id: string) =>
    app.use({ milestones: [...ITEMS.filter((item) => item.id !== id), milestone(`${id}-new`, 4, 6, { title: 'Other words' })] })
  /** The part about ticks whose milestone is gone. */
  const gone = async () => (await page()).body.getElementsByClassName(styles.gone!)[0]?.textContent ?? ''

  test('test_items_are_in_age_order_and_placed_around_the_babys_age', async () => {
    await app.born(5)
    expect(await groups()).toEqual([
      ['0–3 months', 'Earlier', ['a']],
      ['4–6 months', 'Now', ['b', 'b2']],
      ['7–9 months', 'Ahead', ['c']],
    ])
    const shown = await page()
    const here = only(shown.body, '#now')
    expect(sections(shown)).toContain(here)
    expect(here.firstElementChild!.outerHTML).toMatch(/^<h2>4–6/)
    expect(shown.text).toContain('0 done · 2 at this age · 1 ahead · 1 from earlier ages')
    expect(shown.text).toContain('Longer text')
  })

  test('test_an_age_between_two_ranges_points_to_the_next_one', async () => {
    await app.use({ milestones: [milestone('a', 0, 1), milestone('b', 4, 4)] })
    await app.born(2)
    const shown = await page()
    expect(only(shown.body, '#now').firstElementChild!.outerHTML).toMatch(/^<h2>4 months/)
    expect(shown.text).toContain('Go to what comes next')
  })

  test('test_past_the_last_range_there_is_nowhere_to_jump', async () => {
    await app.born(30)
    expect((await page()).html).not.toContain('#now')
  })

  test('test_a_tick_keeps_its_date_through_a_restart_and_a_profile_change', async () => {
    await app.born(5)
    const answer = await tickOn('b', '2026-03-09')
    // There is no other page to go to: the tick is shown where it was made.
    expect([answer.status, ((await answer.json()) as { listed: object[] }).listed]).toEqual([200, [{ id: 'b', tickedOn: '2026-03-09' }]])
    await app.tick('b') // a second tap, on a later day
    await app.born(8, 'Alex')
    await app.use({ milestones: ITEMS })
    expect(await ticked()).toEqual(['b'])
    const shown = await page()
    const date = only(only(shown.body, '#m-b'), `.${styles.done!} time`)
    expect(date.outerHTML).toBe('<time datetime="2026-03-09">9 March 2026</time>')
    expect(date.parentElement!.textContent).toBe('Done, ticked 9 March 2026')
    expect(shown.text).toContain('1 done')
  })

  test('test_untick_removes_only_that_tick', async () => {
    for (const id of ['a', 'b']) await app.tick(id)
    expect(await ticked()).toEqual(['a', 'b'])
    for (let time = 0; time < 2; time++) {
      expect((await app.untick('a')).status).toBe(200)
      expect(await ticked()).toEqual(['b'])
    }
  })

  test('test_a_tick_survives_its_item_leaving_the_content_for_a_while', async () => {
    await app.tick('b')
    await app.use({ milestones: ITEMS.slice(0, 2) })
    expect(await ticked()).toEqual([])
    await app.use({ milestones: ITEMS })
    expect(await ticked()).toEqual(['b'])
  })

  test('test_a_tick_on_a_reworded_milestone_is_still_shown', async () => {
    expect(await gone()).toBe('')
    await tickOn('b', '2026-03-09')
    expect(await gone()).toBe('')
    await reword('b')
    const told = await gone()
    expect(told).toContain('Title b')
    expect(told).toContain('9 March 2026')
    expect(told).not.toContain('Title a')
  })

  test('test_a_tick_from_before_wording_was_kept_learns_it_or_is_still_told', async () => {
    for (const seen of [true, false]) {
      await app.use({ milestones: ITEMS })
      const { db } = app.now().context
      db.exec('DELETE FROM milestones_tick')
      db.exec("INSERT INTO milestones_tick (milestone_id, ticked_on) VALUES ('b', '2026-03-09')")
      if (seen) {
        await app.born(5)
        await app.page('/now')
      }
      await reword('b')
      const told = await gone()
      expect(told, String(seen)).toContain('9 March 2026')
      expect(told, String(seen)).toContain(seen ? 'Title b' : 'wording was not kept')
    }
  })

  test('test_unknown_items_are_refused_and_change_nothing', async () => {
    await app.tick('a')
    for (const action of ['tick', 'untick']) {
      for (const sent of [{ id: 'nope' }, {}]) {
        expect((await app.sendJson('POST', `/api/milestones/${action}`, sent)).status, action).toBe(404)
      }
      // The Python app said 405. Either way, no link or picture on another page can change a tick.
      expect((await app.ask('GET', `/api/milestones/${action}`)).status, action).toBe(404)
      expect((await app.ask('GET', `/api/milestones/${action}?id=a`)).status, action).toBe(404)
    }
    expect(await ticked()).toEqual(['a'])
  })

  test('test_any_id_can_be_ticked_and_is_escaped', async () => {
    const odd = 'a b/"<é>&'
    await app.use({ milestones: [milestone(odd, 0, 3, { title: '<b>', source: ITEMS[1]!.source })] })
    expect((await app.tick(odd)).status).toBe(200)
    const target = milestoneAnchor(odd)
    const shown = await page()
    expect(shown.html).toContain(`id="${target}"`)
    expect(shown.text).toContain('1 done')
    expect(shown.html).not.toContain('<b>')
    expect(document.querySelector('b')).toBeNull()
  })

  test('test_each_item_shows_its_source_and_fetch_date', async () => {
    const { body } = await page()
    for (const id of ['a', 'b', 'b2', 'c']) {
      const card = only(body, `#m-${id}`)
      expect(hrefs(card), id).toContain(`https://example.org/${id}`)
      expect(card.textContent, id).toContain(`Publisher ${id}`)
      expect(fetchedOn(card, '2026-12-01', '1 December 2026'), id).toBe(true)
    }
  })

  test('test_without_a_birth_date_it_asks_for_one_and_can_still_tick', async () => {
    await app.settings({ dueDate: TODAY })
    expect(linkNamed((await page()).body, 'Add a birth date').getAttribute('href')).toBe('/settings')
    expect(new Set((await groups()).map(([, label]) => label))).toEqual(new Set(['']))
    await app.tick('a')
    expect((await page()).text).toContain('1 done · 3 not ticked')
  })

  test('test_it_reassures_only_in_a_sources_words_and_never_gives_a_verdict', async () => {
    await app.born(30) // everything lies behind and nothing is ticked
    let shown = await page()
    expect(shown.text).not.toContain('talk to a doctor') // the app writes no advice of its own
    expect(shown.html).not.toMatch(VERDICTS)
    await app.use({ milestones: ITEMS, notes: [note('calm', 0, 36, REASSURANCE)] })
    shown = await page()
    expect(shown.text).toContain(REASSURANCE)
    expect(hrefs(shown.body)).toContain('https://example.org/calm')
    expect(shown.html).not.toMatch(VERDICTS)
  })

  test('test_no_content_still_gives_a_page', async () => {
    await app.use({})
    expect((await page()).text).toContain('No milestones are listed yet')
  })
})

describe('SampleMilestonesTest', () => {
  test('test_samples_are_labelled', async () => {
    app = await openCase()
    await app.use('samples')
    const samples = (await app.get<Content>('/api/content')).milestones.filter(({ sample }) => sample).length
    expect(samples).toBeGreaterThan(0)
    expect((await app.page('/milestones')).text.split('Sample, not medical information').length - 1).toBe(samples)
  })
})
