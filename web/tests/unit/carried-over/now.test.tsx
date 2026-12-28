// @vitest-environment jsdom
import { beforeEach, describe, expect, test } from 'vitest'
import { addDays } from '../../../shared/dates.ts'
import { activity, milestone, note, REASSURANCE, VERDICTS } from '../open-page.tsx'
import { TODAY } from '../test-app.ts'
import { fetchedOn, hrefs, linkNamed, only, openCase, under, type Case } from './support.tsx'

let app: Case

describe('NowTest', () => {
  beforeEach(async () => {
    app = await openCase()
    await app.use({
      milestones: [
        milestone('old', 0, 3),
        milestone('cur', 4, 6),
        ...[1, 2, 3, 4, 5].map((n) => milestone(`next${n}`, 6 + n, 9 + n)),
      ],
      activities: [activity('early', 0, 3), activity('fits', 3, 5), activity('later', 6, 8)],
    })
  })

  const now = () => app.page('/now')
  /** What to expect, what is coming up and how to help. */
  const parts = async () => {
    const { body } = await now()
    const found = ['What to expect at this age', 'Coming up', 'What you can do to help'].map((heading) => under(body, heading))
    // In this order.
    const all = [...body.querySelectorAll('section')]
    expect(found.map((part) => all.indexOf(part)).toSorted((a, b) => a - b)).toEqual(found.map((part) => all.indexOf(part)))
    return found as [HTMLElement, HTMLElement, HTMLElement]
  }

  test('test_shows_this_age_the_next_few_and_how_to_help', async () => {
    await app.born(5)
    const [expected, ahead, ideas] = await parts()
    expect(expected.textContent).toContain('Title cur')
    expect(expected.textContent).not.toContain('Title old')
    expect(expected.textContent).not.toContain('Title next')
    expect([1, 2, 3, 4, 5].map((n) => ahead.textContent.includes(`Title next${n}`))).toEqual([true, true, true, false, false])
    expect(ideas.textContent).toContain('Step for fits')
    expect(ideas.textContent).not.toContain('Title early')
    expect(ideas.textContent).not.toContain('Title later')
    for (const [part, id] of [[expected, 'cur'], [ahead, 'next1'], [ideas, 'fits']] as const) {
      expect(hrefs(part)).toContain(`https://example.org/${id}`)
      expect(fetchedOn(part, '2026-12-01', '1 December 2026')).toBe(true)
    }
  })

  test('test_it_follows_the_babys_age', async () => {
    await app.born(7)
    const [expected, ahead, ideas] = await parts()
    expect(expected.textContent).toContain('Title next1')
    expect(ahead.textContent).not.toContain('Title next1')
    expect(ahead.textContent).toContain('Title next2')
    expect(ideas.textContent).toContain('Title later')
  })

  test('test_links_lead_to_the_other_screens', async () => {
    await app.born(5)
    // Not those in the header and the bar, which are on every page.
    const links = hrefs(only((await now()).body, 'main'))
    for (const link of ['/milestones#m-cur', '/milestones#now', '/ideas', '/memories', '/settings']) expect(links).toContain(link)
    const { body } = await app.page('/milestones')
    only(body, '#m-cur')
    only(body, '#now')
  })

  test('test_ticked_milestones_are_done_here_and_no_longer_coming_up', async () => {
    await app.born(5)
    for (const id of ['cur', 'next1']) await app.tick(id)
    const [expected, ahead] = await parts()
    expect(expected.textContent).toContain('Done · Movement')
    expect(ahead.textContent).not.toContain('Title next1')
    expect(ahead.textContent).toContain('Title next4')
  })

  test('test_a_long_list_folds_but_loses_nothing', async () => {
    await app.use({ milestones: Array.from({ length: 8 }, (_, n) => milestone(`m${n}`, 4, 6)) })
    await app.born(5)
    const [expected] = await parts()
    expect(expected.textContent).toContain('Show 3 more')
    expect(expected.textContent.split('Title m').length - 1).toBe(8)
  })

  test('test_an_age_without_content_says_so', async () => {
    await app.use({})
    await app.born(5)
    const { text } = await now()
    expect(text).toContain('No milestones are listed for exactly this age')
    expect(text).toContain('Nothing further is listed yet')
    expect(text).toContain('No ideas are listed for exactly this age')
  })

  test('test_without_a_birth_date_it_asks_for_one', async () => {
    for (const dueDate of ['', addDays(TODAY, 14)]) {
      await app.settings({ dueDate })
      const { body, text } = await now()
      expect(linkNamed(body, 'Add a birth date').getAttribute('href')).toBe('/settings')
      expect(text).not.toContain('What to expect at this age')
    }
  })

  test('test_it_reassures_only_in_a_sources_words_and_never_gives_a_verdict', async () => {
    await app.born(5)
    let page = await now()
    expect(page.text).not.toContain('talk to a doctor') // the app writes no advice of its own
    expect(page.html).not.toMatch(VERDICTS)
    await app.use({ notes: [note('calm', 0, 12, REASSURANCE), note('older', 24, 36, 'For later.')] })
    page = await now()
    expect(page.text).toContain(REASSURANCE)
    expect(hrefs(page.body)).toContain('https://example.org/calm')
    expect(page.text).not.toContain('For later.')
    expect(page.html).not.toMatch(VERDICTS)
  })

  test('test_samples_are_labelled', async () => {
    await app.use({ milestones: [milestone('s', 4, 6, { sample: true })], activities: [activity('t', 4, 6, { sample: true })] })
    await app.born(5)
    const { text } = await now()
    expect(text).toContain('Sample, not medical information')
    expect(text).toContain('Sample, not medical advice')
  })
})
