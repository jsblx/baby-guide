// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import Milestones from '../../app/screens/milestones/page.tsx'
import { milestoneAnchor } from '../../shared/milestones.ts'
import { milestone, note, openWith, REASSURANCE, showPage, VERDICTS } from './open-page.tsx'

const ITEMS = [
  milestone('c', 7, 9),
  milestone('a', 0, 3),
  milestone('b', 4, 6),
  milestone('b2', 4, 6, { description: 'Longer text' }),
]
const scrolledTo: string[] = []

beforeEach(() => {
  scrolledTo.length = 0
  // jsdom has no layout, so no scrolling either.
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolledTo.push(this.id)
  }
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const card = (id: string) => document.getElementById(milestoneAnchor(id))!
const button = (id: string) => within(card(id)).getByRole('button')
/** [heading, milestone ids] in page order. */
const groups = () =>
  [...document.querySelectorAll('section')]
    .filter((section) => section.querySelector('li[id]'))
    .map((section) => [section.querySelector('h2')!.textContent.trim(), [...section.querySelectorAll('li[id]')].map(({ id }) => id)])

test('milestones are in age order and placed around the age', async () => {
  const { ask, born } = await openWith({ milestones: ITEMS })
  await born(5)
  const { text } = await showPage(Milestones, ask)
  expect(groups()).toEqual([
    ['0–3 months Earlier', ['m-a']],
    ['4–6 months Now', ['m-b', 'm-b2']],
    ['7–9 months Ahead', ['m-c']],
  ])
  expect(document.getElementById('now')?.textContent).toContain('4–6 months')
  expect(screen.getByRole('link', { name: 'Go to this age' }).getAttribute('href')).toContain('#now')
  expect(text()).toContain('0 done · 2 at this age · 1 ahead · 1 from earlier ages')
  expect(text()).toContain('Longer text')
})

test('an age between two ranges points to the next one, and past the last there is nowhere to go', async () => {
  const { ask, born } = await openWith({ milestones: [milestone('a', 0, 1), milestone('b', 4, 4)] })
  await born(2)
  const { text } = await showPage(Milestones, ask)
  expect(document.getElementById('now')?.textContent).toContain('4 months')
  expect(screen.getByRole('link', { name: 'Go to what comes next' })).toBeTruthy()
  expect(text()).toContain('no milestone list for these ages: 2–3 months, 5–36 months.')
  await born(37)
  expect((await showPage(Milestones, ask)).text()).toContain('content for older children is incomplete')
  expect(document.getElementById('now')).toBeNull()
  expect(screen.queryByRole('link', { name: /^Go to/ })).toBeNull()
})

test('the age is shown in the words of the source, which also part the groups', async () => {
  const { ask } = await openWith({ milestones: [milestone('a', 0, 3, { age_label: 'By 3 months' }), milestone('b', 0, 3)] })
  await showPage(Milestones, ask)
  expect(groups()).toEqual([['By 3 months', ['m-a']], ['0–3 months', ['m-b']]])
})

test('ticking and unticking, with the date, and a double tap counts once', async () => {
  const { ask, born } = await openWith({ milestones: ITEMS })
  await born(5)
  const { text, requests } = await showPage(Milestones, ask)
  const clock = vi.spyOn(Event.prototype, 'timeStamp', 'get').mockReturnValue(1000)
  button('b').focus()
  fireEvent.click(screen.getByRole('button', { name: 'Tick: Title b' }))
  await within(card('b')).findByText(/Done, ticked/)
  expect(within(card('b')).getByText('28 December 2026').getAttribute('datetime')).toBe('2026-12-28')
  expect(text()).toContain('1 done · 1 at this age')
  expect(document.activeElement).toBe(button('b'))

  clock.mockReturnValue(1300)
  fireEvent.click(button('b'))
  clock.mockReturnValue(3000)
  expect(requests.filter((request) => request.startsWith('POST'))).toEqual(['POST /api/milestones/tick'])
  fireEvent.click(screen.getByRole('button', { name: 'Untick: Title b' }))
  await screen.findByRole('button', { name: 'Tick: Title b' })
  expect(text()).toContain('0 done · 2 at this age')
  clock.mockRestore()
})

test('several quick ticks all stay', async () => {
  const { ask } = await openWith({ milestones: ITEMS })
  // The first answer takes longest.
  const waits = [40, 20, 0]
  await showPage(Milestones, async (method, ...rest) => {
    const answer = await ask(method, ...rest)
    if (method === 'POST') await new Promise((resolve) => setTimeout(resolve, waits.shift()))
    return answer
  })
  for (const id of ['a', 'b', 'c']) fireEvent.click(button(id))
  await waitFor(() => expect(screen.getAllByText('Untick')).toHaveLength(3))
  await new Promise((resolve) => setTimeout(resolve, 60))
  expect(screen.getAllByText('Untick')).toHaveLength(3)
})

test('a refused tick says why, at its milestone', async () => {
  const { ask } = await openWith({ milestones: ITEMS })
  await showPage(Milestones, (method, ...rest) =>
    method === 'POST' ? Promise.resolve(Response.json({ error: 'Not in the list.' }, { status: 404 })) : ask(method, ...rest))
  fireEvent.click(button('b'))
  expect((await within(card('b')).findByRole('alert')).textContent).toBe('Not in the list.')
  expect(button('b').textContent).toBe('Tick')
})

test('ticks on milestones that have gone are still shown, with their source', async () => {
  const first = await openWith({ milestones: ITEMS })
  await first.tick('b')
  first.context.db.exec("INSERT INTO milestones_tick (milestone_id, ticked_on) VALUES ('older', '2026-03-09')")
  expect((await showPage(Milestones, first.ask)).text()).toContain('Title b')
  const { ask } = await openWith({ milestones: [ITEMS[1]!, milestone('b-new', 4, 6, { title: 'Other words' })] }, first.dataDir)
  await showPage(Milestones, ask)
  const gone = screen.getByRole('heading', { name: 'Ticked before, no longer listed' }).parentElement!
  const [older, reworded] = within(gone).getAllByRole('listitem').map(({ textContent }) => textContent)
  expect(older).toBe('A milestone (its wording was not kept)Ticked 9 March 2026No source is on record for this wording.')
  expect(reworded).toBe('Title bTicked 28 December 2026Source: Publisher b, fetched 1 December 2026')
  const sources = screen.getByRole('heading', { name: 'Sources on this page' }).parentElement!
  expect(within(sources).getAllByRole('link').map(({ textContent }) => textContent)).toEqual(['Publisher a', 'Publisher b-new', 'Publisher b'])
})

test('each milestone shows its source and fetch date, and the page lists them all', async () => {
  const { ask } = await openWith({ milestones: ITEMS, notes: [note('calm', 0, 36, REASSURANCE, ['Entry'])] })
  const { text } = await showPage(Milestones, ask)
  for (const id of ['a', 'b', 'b2', 'c']) {
    expect(card(id).textContent).toContain(`Source: Publisher ${id}, fetched 1 December 2026`)
    expect(within(card(id)).getByRole('link').getAttribute('href')).toBe(`https://example.org/${id}`)
  }
  for (const id of ['a', 'b', 'b2', 'c', 'calm']) {
    expect(text()).toContain(`Publisher ${id} (example.org/${id}), fetched 1 December 2026`)
  }
  expect(text()).toContain('Other sources, as links only')
})

test('with an age only the notes for that age are shown and cited, without one all of them', async () => {
  const { ask, born, saveProfile } = await openWith({
    milestones: ITEMS,
    notes: [note('inside', 4, 6, 'Fits the age'), note('outside', 12, 18, 'For later')],
  })
  await born(5)
  const { text } = await showPage(Milestones, ask)
  expect(text()).toContain('Fits the age')
  expect(text()).toContain('Publisher inside (example.org/inside)')
  expect(text()).not.toContain('For later')
  expect(text()).not.toContain('Publisher outside')
  await saveProfile({ name: '', birthDate: null, dueDate: null })
  const all = await showPage(Milestones, ask)
  expect(all.text()).toContain('Fits the age')
  expect(all.text()).toContain('For later')
  expect(all.text()).toContain('Publisher outside (example.org/outside)')
})

test('any id can be ticked and linked to, and text is never markup', async () => {
  const odd = 'a b/"<é>&~%20'
  const { ask } = await openWith({
    milestones: [milestone(odd, 0, 3, { title: '<b>', source: ITEMS[0]!.source })],
    notes: [note('n', 0, 36, '<b>a</b>', ['<b>'])],
  })
  const anchor = milestoneAnchor(odd)
  expect(anchor).not.toMatch(/[\s%]/)
  const { container } = await showPage(Milestones, ask, `/milestones#${anchor}`)
  expect(scrolledTo).toEqual([anchor])
  fireEvent.click(screen.getByRole('button', { name: 'Tick: <b>' }))
  await screen.findByRole('button', { name: 'Untick: <b>' })
  expect(container.querySelector('b')).toBeNull()
})

test('a page opened at a part of it goes there once it has loaded, and only then', async () => {
  const { ask, born } = await openWith({ milestones: ITEMS })
  await born(5)
  await showPage(Milestones, ask, '/milestones#now')
  expect(scrolledTo).toEqual(['now'])
  fireEvent.click(button('a'))
  await within(card('a')).findByText(/Done, ticked/)
  expect(scrolledTo).toEqual(['now'])
})

test('without a birth date it asks for one and can still tick', async () => {
  const { ask, saveProfile, tick } = await openWith({ milestones: ITEMS })
  await saveProfile({ name: '', birthDate: null, dueDate: '2026-12-28' })
  await tick('a')
  const { text } = await showPage(Milestones, ask)
  expect(screen.getByRole('link', { name: 'Add a birth date' }).getAttribute('href')).toBe('/settings')
  expect(groups().map(([heading]) => heading)).toEqual(['0–3 months', '4–6 months', '7–9 months'])
  expect(text()).toContain('1 done · 3 not ticked')
})

test('it reassures only in the words of a source and never gives a verdict', async () => {
  const { ask, born, dataDir } = await openWith({ milestones: ITEMS })
  await born(30) // everything lies behind and nothing is ticked
  const { text } = await showPage(Milestones, ask)
  expect(text()).not.toContain('talk to a doctor') // the app writes no advice of its own
  expect(text()).not.toMatch(VERDICTS)
  const second = await openWith({ milestones: ITEMS, notes: [note('calm', 0, 36, REASSURANCE)] }, dataDir)
  const again = await showPage(Milestones, second.ask)
  expect(again.text()).toContain(REASSURANCE)
  expect(again.text()).not.toMatch(VERDICTS)
})

test('samples are labelled, and no content still gives a page', async () => {
  const { ask, dataDir } = await openWith({ milestones: [milestone('s', 0, 3, { sample: true })] })
  expect((await showPage(Milestones, ask)).text()).toContain('Sample, not medical information')
  const { text } = await showPage(Milestones, (await openWith({}, dataDir)).ask)
  expect(text()).toContain('No milestones are listed yet.')
  expect(text()).toContain('Nothing has been fetched from a health source yet.')
  expect(text()).toContain('Nothing on this page comes from a health source.')
})
