// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import Now from '../../app/screens/now/page.tsx'
import { NO_VIDEO } from '../../app/components/Sourced.tsx'
import { activity, milestone, note, openWith, REASSURANCE, showPage, VERDICTS } from './open-page.tsx'

const CONTENT = {
  milestones: [milestone('old', 0, 3), milestone('cur', 4, 6), ...[1, 2, 3, 4, 5].map((n) => milestone(`next${n}`, 6 + n, 9 + n))],
  activities: [activity('early', 0, 3), activity('fits', 3, 5), activity('later', 6, 8)],
}
let opened: Awaited<ReturnType<typeof openWith>>

beforeEach(async () => {
  opened = await openWith(CONTENT)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const show = () => showPage(Now, opened.ask)
const section = (name: string) => screen.getByRole('heading', { name }).parentElement!
const sections = () => ['What to expect at this age', 'Coming up', 'What you can do to help'].map(section)
const titles = (part: HTMLElement) => [...part.querySelectorAll('h3')].map(({ textContent }) => textContent)

test('it shows this age, the next few and how to help, each with its source', async () => {
  await opened.born(5)
  const { text } = await show()
  expect(sections().map(titles)).toEqual([['Title cur'], ['Title next1', 'Title next2', 'Title next3'], ['Title fits']])
  const [expected, ahead, ideas] = sections()
  // Beside each item, not only at the end of the page.
  expect(ahead!.textContent).toContain('Source: Publisher next1, fetched 1 December 2026')
  expect(ideas!.textContent).toContain('Source: Publisher fits, fetched 1 December 2026')
  expect(expected!.textContent).toContain('Movement · 4–6 months')
  expect(expected!.textContent).toContain('Source: Publisher cur, fetched 1 December 2026')
  expect(ideas!.textContent).toContain('Step for fits')
  const sources = section('Sources on this page')
  expect([...sources.querySelectorAll('li a')].map((link) => link.getAttribute('href'))).toEqual(
    ['cur', 'next1', 'next2', 'next3', 'fits'].map((id) => `https://example.org/${id}`),
  )
  expect(text()).toContain('Other sources, as links only')
})

test('it follows the age', async () => {
  await opened.born(7)
  await show()
  expect(sections().map(titles)).toEqual([['Title next1'], ['Title next2', 'Title next3', 'Title next4'], ['Title later']])
})

test('links lead to the other screens', async () => {
  await opened.born(5)
  const { container } = await show()
  const links = [...container.querySelectorAll('a')].map((link) => link.getAttribute('href'))
  expect(links).toEqual(expect.arrayContaining(['/milestones#m-cur', '/milestones#now', '/milestones', '/ideas', '/memories', '/settings']))
})

test('ticked milestones are done here and no longer coming up', async () => {
  await opened.born(5)
  await opened.tick('cur')
  await opened.tick('next1')
  await show()
  const [expected, ahead] = sections()
  expect(expected!.textContent).toContain('Done · Movement')
  expect(titles(ahead!)).toEqual(['Title next2', 'Title next3', 'Title next4'])
})

test('a long list folds but loses nothing', async () => {
  const many = Array.from({ length: 8 }, (_, n) => n)
  opened = await openWith({ milestones: many.map((n) => milestone(`m${n}`, 4, 6)), activities: many.map((n) => activity(`a${n}`, 4, 6)) })
  await opened.born(5)
  await show()
  const [expected, , ideas] = sections()
  expect(expected!.querySelector('details')!.querySelectorAll('h3')).toHaveLength(3)
  expect(expected!.textContent).toContain('Show 3 more')
  expect(ideas!.textContent).toContain('Show 5 more')
  expect([titles(expected!).length, titles(ideas!).length]).toEqual([8, 8])
})

test('a video is linked, and its absence is said', async () => {
  await opened.born(5)
  expect((await show()).text()).toContain(NO_VIDEO)
  opened = await openWith({ activities: [activity('v', 4, 6, { video_url: 'https://example.org/video' })] })
  await opened.born(5)
  expect((await show()).text()).not.toContain(NO_VIDEO)
  const video = screen.getByRole('link', { name: 'Watch the video (opens outside the app)' })
  expect([video.getAttribute('href'), video.getAttribute('target')]).toEqual(['https://example.org/video', '_blank'])
})

test('an age without content says so', async () => {
  opened = await openWith({})
  await opened.born(5)
  const { text } = await show()
  for (const words of [
    'Nothing has been fetched', 'No milestones are listed for exactly this age', 'Nothing further is listed yet', 'No ideas are listed for exactly this age',
  ]) expect(text()).toContain(words)
  expect(text()).not.toContain(NO_VIDEO)
  opened = await openWith(CONTENT)
  await opened.born(37)
  expect((await show()).text()).toContain('content for older children is incomplete')
})

test('without a birth date it asks for one', async () => {
  for (const dueDate of [null, '2027-01-11']) {
    await opened.saveProfile({ name: '', birthDate: null, dueDate })
    const { text } = await show()
    expect(text()).toContain(dueDate ? 'Due in 2 weeks' : 'Add a birth date or due date to see the age.')
    expect(screen.getByRole('link', { name: 'Add a birth date' }).getAttribute('href')).toBe('/settings')
    expect(text()).not.toContain('What to expect at this age')
    expect(text()).toContain('Nothing on this page comes from a health source.')
  }
})

test('it reassures only in the words of a source and never gives a verdict', async () => {
  await opened.born(5)
  const { text } = await show()
  expect(text()).not.toContain('talk to a doctor') // the app writes no advice of its own
  expect(text()).not.toMatch(VERDICTS)
  opened = await openWith({ notes: [note('calm', 0, 12, REASSURANCE), note('older', 24, 36, 'For later.')] })
  await opened.born(5)
  const again = await show()
  expect(again.text()).toContain(REASSURANCE)
  expect(again.text()).toContain('Source: Publisher calm')
  expect(again.text()).not.toContain('For later.')
  expect(again.text()).not.toMatch(VERDICTS)
})

// tests/test_sources.py: test_the_sources_age_words_are_shown_instead_of_a_range
test('the age is shown in the words of the source', async () => {
  opened = await openWith({ milestones: [milestone('a', 24, 36, { age_label: 'By 3 years' })] })
  await opened.born(30)
  const { text } = await show()
  expect(text()).toContain('By 3 years')
  expect(text()).not.toContain('24–36 months')
})

test('samples are labelled', async () => {
  opened = await openWith({ milestones: [milestone('s', 4, 6, { sample: true })], activities: [activity('t', 4, 6, { sample: true })] })
  await opened.born(5)
  const { text } = await show()
  expect(text()).toContain('Sample, not medical information')
  expect(text()).toContain('Sample, not medical advice')
})

test('a failed read says so', async () => {
  await opened.born(5)
  await expect(
    showPage(Now, (method, address) =>
      address.endsWith('/ticks') ? Promise.resolve(Response.json({ error: 'No ticks.' }, { status: 500 })) : opened.ask(method, address)),
  ).rejects.toThrow()
  expect((await screen.findByRole('alert', {}, { timeout: 3000 })).textContent).toBe('No ticks.')
})
