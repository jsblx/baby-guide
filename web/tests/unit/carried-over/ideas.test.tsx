// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, test } from 'vitest'
import { addDays, addMonths } from '../../../shared/dates.ts'
import { TODAY } from '../test-app.ts'
import { attributes, hrefs, linkNamed, only, openCase, outside, type Case, type Shown } from './support.tsx'

const SOURCE = { name: 'A source', url: 'https://example.org/a', fetched: '2026-03-04' }
const activity = (id: string, start: number, end: number, extra: object = {}) => ({
  id,
  title: `Idea ${id}`,
  age_months: { from: start, to: end },
  steps: [`First ${id}`, `Then ${id}`],
  source: SOURCE,
  ...extra,
})
const ACTIVITIES = [
  activity('newborn', 0, 1, { area: 'movement' }),
  activity('talk', 3, 5, { area: 'language', video_url: 'https://example.org/video?a=1&b=2' }),
  activity('play', 4, 4, { area: 'social', sample: true }),
  activity('anyarea', 3, 8),
]

let app: Case

beforeEach(async () => {
  app = await openCase()
  await app.use({ activities: ACTIVITIES })
})

async function baby({ months, dueDate = '' }: { months?: number; dueDate?: string }) {
  const birthDate = months === undefined ? '' : addMonths(TODAY, -months)
  expect((await app.settings({ birthDate, dueDate })).status).toBe(200)
}

const ideas = (query = '') => app.page(`/ideas${query && `?${query}`}`)
const titles = ({ body }: Shown) =>
  [...body.querySelectorAll('h2')].flatMap(({ textContent }) => /^Idea (\w+)$/.exec(textContent)?.[1] ?? [])
const shown = async (query = '') => titles(await ideas(query))

describe('IdeasTest', () => {
  test('test_defaults_to_the_babys_current_age', async () => {
    await baby({ months: 4 })
    expect(await shown()).toEqual(['talk', 'anyarea', 'play'])
    const page = await ideas()
    const [option, ...more] = document.querySelector('select')!.selectedOptions
    expect([option!.value, option!.textContent, more]).toEqual(['4', '4 months', []])
    expect(page.text).toContain('current age')
  })

  test('test_without_a_date_all_ages_are_shown', async () => {
    expect(await shown()).toEqual(['newborn', 'talk', 'anyarea', 'play'])
    const link = [...(await ideas()).body.querySelectorAll('main a')].find(({ textContent }) => textContent.startsWith('Add a birth date'))
    expect(link?.getAttribute('href')).toBe('/settings')
  })

  test('test_before_birth_the_newborn_ideas_are_shown', async () => {
    await baby({ dueDate: addDays(TODAY, 30) })
    expect(await shown()).toEqual(['newborn'])
  })

  test('test_another_age_or_all_ages_can_be_picked', async () => {
    await baby({ months: 4 })
    expect(await shown('age=1')).toEqual(['newborn'])
    const back = [...(await ideas('age=1')).body.querySelectorAll('a')].find(({ textContent }) => textContent.startsWith('Back to your baby'))
    expect(back?.getAttribute('href')).toBe('/ideas')
    expect(await shown('age=all')).toEqual(['newborn', 'talk', 'anyarea', 'play'])
  })

  test('test_areas_narrow_the_list_and_keep_a_picked_age', async () => {
    await baby({ months: 4 })
    expect(await shown('area=language')).toEqual(['talk'])
    expect(await shown('age=0&area=movement')).toEqual(['newborn'])
    // The age form sends the area along.
    await ideas('area=language')
    fireEvent.change(screen.getByLabelText('Age'), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Show' }))
    await screen.findByRole('heading', { name: 'At 5 months' })
    expect(screen.getByRole('link', { name: 'Language' }).getAttribute('aria-current')).toBe('true')
    expect(screen.getByRole('link', { name: 'Language' }).getAttribute('href')).toBe('/ideas?age=5&area=language')
    expect([...document.querySelectorAll('article h2')].map(({ textContent }) => textContent)).toEqual(['Idea talk'])
    expect(hrefs((await ideas()).body)).toContain('/ideas?area=social')
    expect(hrefs((await ideas('age=1')).body)).toContain('/ideas?age=1&area=social')
  })

  test('test_bad_choices_fall_back_to_the_defaults', async () => {
    await baby({ months: 4 })
    for (const query of [
      'age=-1', 'age=abc', 'age=%C2%B2', 'age=999', `age=${'9'.repeat(5000)}`, 'area=flying', 'age=&area=',
    ]) {
      expect(await shown(query), query.slice(0, 20)).toEqual(['talk', 'anyarea', 'play'])
    }
  })

  test('test_nothing_for_this_age_says_so', async () => {
    await baby({ months: 30 })
    expect(await shown()).toEqual([])
    const page = await ideas()
    expect(page.text).toContain('No ideas for 30 months yet.')
    expect(hrefs(page.body)).toContain('/ideas?age=all')
    expect((await ideas('age=4&area=movement')).text).toContain('No Movement ideas for 4 months yet.')
  })

  test('test_an_item_opens_to_steps_source_date_and_video', async () => {
    const page = await ideas('area=language')
    const card = only(page.body, 'article details')
    const summary = only(card, 'summary')
    expect(card.firstElementChild).toBe(summary)
    summary.remove()
    const steps = [...card.querySelectorAll('li')].map(({ outerHTML }) => outerHTML)
    expect(steps).toContain('<li>First talk</li>')
    expect(steps).toContain('<li>Then talk</li>')
    expect(steps.indexOf('<li>First talk</li>')).toBeLessThan(steps.indexOf('<li>Then talk</li>'))
    expect(attributes(linkNamed(card, 'A source'))).toEqual(outside('https://example.org/a'))
    // The day is in words here, and for machines as in the Python app.
    expect(card.textContent).toContain('fetched 4 March 2026')
    expect(only(card, 'time').getAttribute('datetime')).toBe('2026-03-04')
    const video = linkNamed(card, 'Watch a video (opens outside the app)')
    expect(attributes(video)).toEqual(outside('https://example.org/video?a=1&b=2'))
    expect(card.textContent).toContain('opens outside the app')
  })

  test('test_no_video_link_or_player_unless_the_item_has_one', async () => {
    expect((await ideas('area=social')).text).not.toContain('Watch a video')
    const all = await ideas('age=all')
    // The idea with a video is among them.
    expect(titles(all)).toContain('talk')
    expect(hrefs(all.body)).toContain('https://example.org/video?a=1&b=2')
    const players = 'iframe, video, embed, object'
    expect(all.html).not.toMatch(/<(iframe|video|embed|object)/i)
    expect(document.querySelectorAll(players)).toHaveLength(0)
    // Nor once every idea is opened.
    for (const summary of document.querySelectorAll('summary')) fireEvent.click(summary)
    for (const details of document.querySelectorAll('details')) {
      details.open = true
      fireEvent(details, new Event('toggle'))
    }
    expect(document.querySelectorAll('article details[open]')).toHaveLength(ACTIVITIES.length)
    expect(document.querySelectorAll(players)).toHaveLength(0)
  })

  test('test_samples_are_labelled_and_content_is_escaped', async () => {
    await app.use({ activities: [activity('x', 0, 1, { sample: true, description: '<script>a()</script>' })] })
    const page = await ideas()
    expect(only(page.body, 'summary').textContent).toContain('Sample, not medical advice')
    expect(page.html).toContain('&lt;script&gt;')
    expect(page.html).not.toContain('<script>a')
    expect([...document.scripts].map(({ text }) => text)).not.toContain('a()')
  })

  test('test_no_content_at_all', async () => {
    await app.use({ activities: [] })
    expect((await ideas()).text).toContain('No ideas yet.')
  })
})
