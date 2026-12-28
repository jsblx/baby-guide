// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { contentDir, loadContent } from '../../server/content.ts'
import { currentAge, type Age } from '../../shared/ages.ts'
import type { Activity, Content } from '../../shared/content.ts'
import { uncovered } from '../../shared/coverage.ts'
import { createClient } from '../../app/data/client.ts'
import Ideas from '../../app/screens/ideas/page.tsx'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const SOURCE = { name: 'A source', url: 'https://example.org/a', fetched: '2026-03-04' }
const activity = (id: string, start: number, end: number, extra: Partial<Activity> = {}): Activity => ({
  id,
  title: `Idea ${id}`,
  age: { start, end },
  steps: [`First ${id}`, `Then ${id}`],
  description: '',
  sample: false,
  source: SOURCE,
  ...extra,
})
const ACTIVITIES = [
  activity('newborn', 0, 1, { area: 'movement' }),
  activity('talk', 3, 5, { area: 'language', videoUrl: 'https://example.org/video?a=1&b=2' }),
  activity('anyarea', 3, 8),
  activity('play', 4, 4, { area: 'social', sample: true }),
]
const born = (months: number): Age => ({ text: '', born: true, months, days: 0 })

/** Opens the screen at an address and waits until it is there. */
async function open(address = '/ideas', age: Age | null = born(4), content: Partial<Content> = { activities: ACTIVITIES }) {
  const profile = { name: '', birthDate: null, dueDate: null, age }
  const all: Content = { milestones: [], activities: [], notes: [], links: [], ...content }
  vi.stubGlobal('fetch', (url: string) => Promise.resolve(Response.json(url === '/api/profile' ? profile : all)))
  const router = createMemoryRouter([{ path: '/ideas', element: <Ideas /> }], { initialEntries: [address] })
  render(<QueryClientProvider client={createClient()}><RouterProvider router={router} /></QueryClientProvider>)
  await screen.findByLabelText('Age')
  return router
}

const shown = () => screen.queryAllByRole('heading', { level: 2, name: /^Idea / }).map((title) => title.textContent.slice(5))
const picked = () => screen.getByLabelText<HTMLSelectElement>('Age').selectedOptions[0]!.textContent
const link = (name: string) => screen.getByRole('link', { name })
const text = () => document.body.textContent

test("starts at the baby's current age", async () => {
  await open()
  expect(shown()).toEqual(['talk', 'anyarea', 'play'])
  expect(picked()).toBe('4 months')
  expect(screen.getByRole('heading', { name: 'At 4 months' })).toBeTruthy()
  expect(text()).toContain("Your baby's current age.")
})

test('without a date all ages are shown', async () => {
  await open('/ideas', null)
  expect(shown()).toEqual(['newborn', 'talk', 'anyarea', 'play'])
  expect(picked()).toBe('All ages')
  expect(link('Add a birth date or due date').getAttribute('href')).toBe('/settings')
})

test('before birth the newborn ideas are shown', async () => {
  await open('/ideas', currentAge(null, '2027-01-20', '2026-12-28'))
  expect(shown()).toEqual(['newborn'])
  expect(text()).toContain('Ideas for a newborn, ready for the birth.')
})

test('another age or all ages can be picked, and the way back shows the current one again', async () => {
  const router = await open('/ideas?area=movement')
  expect(shown()).toEqual([])
  fireEvent.change(screen.getByLabelText('Age'), { target: { value: '1' } })
  fireEvent.click(screen.getByRole('button', { name: 'Show' }))
  await screen.findByRole('heading', { name: 'At 1 month' })
  // The area is kept.
  expect(Object.fromEntries(new URLSearchParams(router.state.location.search))).toEqual({ age: '1', area: 'movement' })
  expect(shown()).toEqual(['newborn'])
  fireEvent.click(link("Back to your baby's age"))
  await screen.findByRole('heading', { name: 'At 4 months' })
  expect(picked()).toBe('4 months')
  cleanup()
  await open('/ideas?age=all')
  expect(shown()).toEqual(['newborn', 'talk', 'anyarea', 'play'])
})

test('areas narrow the list and keep a picked age', async () => {
  await open('/ideas?area=language')
  expect(shown()).toEqual(['talk'])
  const areas = within(screen.getByRole('navigation', { name: 'Areas' }))
  expect(areas.getAllByRole('link').map((chip) => [chip.textContent, chip.getAttribute('href'), chip.getAttribute('aria-current')])).toEqual([
    ['All areas', '/ideas', null],
    ['Movement', '/ideas?area=movement', null],
    ['Language', '/ideas?area=language', 'true'],
    ['Social and emotional', '/ideas?area=social', null],
    ['Thinking and learning', '/ideas?area=cognitive', null],
  ])
  cleanup()
  await open('/ideas?age=0&area=movement')
  expect(shown()).toEqual(['newborn'])
  expect(link('Social and emotional').getAttribute('href')).toBe('/ideas?age=0&area=social')
})

test.each(['age=-1', 'age=abc', 'age=%C2%B2', 'age=999', `age=${'9'.repeat(5000)}`, 'area=flying', 'area=toString', 'age=&area='])(
  'a bad choice falls back to the default: %.20s',
  async (query) => {
    await open(`/ideas?${query}`)
    expect(shown()).toEqual(['talk', 'anyarea', 'play'])
  },
)

test('nothing for this age says so', async () => {
  await open('/ideas', born(30))
  expect(shown()).toEqual([])
  expect(text()).toContain('No ideas for 30 months yet.')
  expect(link('See all ideas').getAttribute('href')).toBe('/ideas?age=all')
  cleanup()
  await open('/ideas?area=movement')
  expect(text()).toContain('No Movement ideas for 4 months yet.')
})

// tests/test_ideas.py: test_no_content_at_all
test('no content at all says so', async () => {
  await open('/ideas', null, {})
  expect(text()).toContain('No ideas yet.')
})

test('an idea opens to its steps, video, source and date', async () => {
  await open('/ideas?area=language')
  const idea = within(screen.getByRole('article'))
  expect(idea.getByText('Language · 3–5 months')).toBeTruthy()
  expect(idea.getAllByRole('listitem', { hidden: true }).map((step) => step.textContent)).toEqual(['First talk', 'Then talk'])
  const video = idea.getByText('Watch a video (opens outside the app)')
  expect(['href', 'target', 'rel'].map((name) => video.getAttribute(name))).toEqual([
    'https://example.org/video?a=1&b=2', '_blank', 'noopener noreferrer',
  ])
  expect(idea.getByText(/^Source:/).textContent).toBe('Source: A source (example.org/a), fetched 4 March 2026')
})

test('no video or player where there is none, samples are labelled, and content is only text', async () => {
  await open('/ideas?area=social', born(4), { activities: [...ACTIVITIES, activity('x', 4, 4, { area: 'social', description: '<b>a</b>' })] })
  expect(text()).not.toContain('Watch a video')
  expect(text()).toContain('The sources used link no video for what is shown here.')
  expect(document.querySelector('iframe, video, embed, object, b')).toBeNull()
  expect(screen.getAllByText('Sample, not medical advice')).toHaveLength(1)
  // Seen before the idea is opened.
  expect(screen.getByText('Sample, not medical advice').closest('summary')).toBeTruthy()
  expect(text()).toContain('<b>a</b>')
})

describe('sources', () => {
  const listed = () => within(screen.getByRole('heading', { name: 'Sources on this page' }).parentElement!)

  test('the page lists the source of each idea it shows, once, and of no other', async () => {
    const nhs = {
      name: 'NHS website', url: 'https://nhs.example/play', fetched: '2026-03-05', note: 'For England.',
      attribution: 'Information from the NHS website, as at 050326', licence: 'Licensed', licenceUrl: 'https://example.org/licence',
    }
    const activities = [...ACTIVITIES, activity('nhs', 4, 4, { source: nhs, ageLabel: 'From 4 months' })]
    await open('/ideas', born(4), { activities })
    expect(text()).toContain('From 4 months')
    expect(listed().getAllByRole('listitem').map((entry) => entry.textContent)).toEqual([
      'A source (example.org/a), fetched 4 March 2026',
      'NHS website (nhs.example/play), fetched 5 March 2026 · Information from the NHS website, as at 050326 · For England.',
    ])
    expect(listed().getByText(/^Licensed\./)).toBeTruthy()
    expect(listed().getByRole('link', { name: 'Read the licence' }).getAttribute('href')).toBe(nhs.licenceUrl)
    cleanup()
    await open('/ideas?age=1', born(4), { activities })
    expect(listed().getAllByRole('listitem')).toHaveLength(1)
  })

  test('before anything is fetched, the page says so, and shows the sources that are only linked to', async () => {
    const content = loadContent(contentDir)
    await open('/ideas', born(5), content)
    expect(text()).toContain('Nothing has been fetched from a health source yet.')
    expect(text()).toContain('No ideas for 5 months yet.')
    expect(text()).not.toContain('Sample')
    expect(listed().getByText('Nothing on this page comes from a health source.')).toBeTruthy()
    expect(document.querySelector('time')).toBeNull()
    for (const { name, title, url, reason } of content.links) {
      expect(link(`${name}: ${title}`).getAttribute('href')).toBe(url)
      expect(text()).toContain(`${reason} Nothing is fetched from it.`)
    }
  })

  test('ages without content are named', async () => {
    await open('/ideas', born(4), { activities: [activity('x', 3, 5)] })
    expect(text()).toContain('The sources used have no ideas for these ages: 0–2 months, 6–36 months.')
    expect(uncovered([{ age: { start: 0, end: 0 } }, { age: { start: 2, end: 60 } }])).toBe('1 month')
    expect(uncovered([{ age: { start: 0, end: 36 } }])).toBe('')
  })
})

test('a server that does not answer is said', async () => {
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ error: 'Not now.' }, { status: 400 })))
  const router = createMemoryRouter([{ path: '/ideas', element: <Ideas /> }], { initialEntries: ['/ideas'] })
  render(<QueryClientProvider client={createClient()}><RouterProvider router={router} /></QueryClientProvider>)
  expect((await screen.findByRole('alert', {}, { timeout: 4000 })).textContent).toBe('Not now.')
})
