// @vitest-environment jsdom
import type { ComponentType } from 'react'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import Ideas from '../../app/screens/ideas/page.tsx'
import NewMemory from '../../app/screens/memories/page.new.tsx'
import Memories from '../../app/screens/memories/page.tsx'
import type { MemoriesAnswer } from '../../app/screens/memories/memory.ts'
import Milestones from '../../app/screens/milestones/page.tsx'
import Now from '../../app/screens/now/page.tsx'
import Settings from '../../app/screens/settings/page.tsx'
import { contentDir, loadContent } from '../../server/content.ts'
import { addExamples, EXAMPLE_NAME } from '../../server/examples.ts'
import { FETCHING, fetchSources, newStatus, TRY_AGAIN } from '../../server/preview-fetch.ts'
import type { Ticks } from '../../shared/milestones.ts'
import { Fetcher } from '../../update/fetch.ts'
import * as run from '../../update/run.ts'
import { showPage } from './open-page.tsx'
import { openApp } from './test-app.ts'
import { fakeWeb, MILESTONES_URL, NHS_SITE, NHS_URL, PREVIEW_PAGES, PREVIEW_SITES } from './update-pages.ts'

// The preview fetches the sources by itself, as in tests/test_preview_fetch.py. The sources are
// stand-ins with made-up pages; nothing touches the network.

const MAIN: [string, ComponentType][] = [['Now', Now], ['Milestones', Milestones], ['Ideas', Ideas], ['Memories', Memories]]
const NOTHING_YET = 'There is nothing from a health source to show here yet.'
const COMMAND = /update\.ts|app\.update/

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** Something to wait for. */
function signal() {
  let resolve = () => {}
  const promise = new Promise<void>((done) => (resolve = done))
  return { promise, resolve: () => resolve() }
}

/** The preview's app with its made-up data, before anything is fetched. */
async function openPreview(dataDir?: string) {
  const fetching = newStatus()
  const opened = await openApp(dataDir, { fetching })
  const { context, screens, ask } = opened
  addExamples(context, screens)
  const fetchFrom = (fetcher: Fetcher) =>
    fetchSources(context, screens, fetching, { sites: PREVIEW_SITES, fetcher, say: () => undefined })
  return {
    ...opened,
    fetchAll: (pages: Parameters<typeof fakeWeb>[0] = {}) => fetchFrom(fakeWeb({ ...PREVIEW_PAGES, ...pages }).fetcher),
    /** Fetches up to this address and waits there until it is let go. */
    holdAt: async (address: string) => {
      const { send } = fakeWeb(PREVIEW_PAGES)
      const reached = signal()
      const go = signal()
      const fetcher = new Fetcher({
        sleep: () => Promise.resolve(),
        send: async (url) => {
          if (url === address) {
            reached.resolve()
            await go.promise
          }
          return send(url)
        },
      })
      const done = fetchFrom(fetcher)
      await reached.promise
      return () => {
        go.resolve()
        return done
      }
    },
    post: (address: string, body: object) => ask('POST', address, { 'Content-Type': 'application/json' }, JSON.stringify(body)),
    text: async (Page: ComponentType) => (await showPage(Page, ask)).text(),
    ticks: () => opened.get<Ticks>('/api/milestones/ticks'),
    memories: async () => (await opened.get<MemoriesAnswer>('/api/memories')).entries,
  }
}

test('every screen has content for the baby without a restart', async () => {
  const { fetchAll, text } = await openPreview()
  await fetchAll()
  const now = await text(Now)
  for (const words of [EXAMPLE_NAME, '6 months, ', 'Wave 6 months', 'Spoon in a tin']) expect(now).toContain(words)
  expect(now).not.toContain('No milestones are listed for exactly this age')
  expect(await text(Milestones)).toContain('Wave 8 months')
  expect(await text(Ideas)).toContain('Humming time')
  for (const [, Page] of MAIN) {
    expect(await text(Page)).not.toContain(NOTHING_YET)
    expect(screen.queryByRole('status')).toBeNull()
  }
})

test('the app answers while it fetches, and says so', async () => {
  const { holdAt, text } = await openPreview()
  const letGo = await holdAt(NHS_URL)
  for (const [name, Page] of MAIN) {
    const page = await text(Page)
    expect(screen.getByRole('status').textContent, name).toBe(FETCHING)
    expect(page, name).toContain(NOTHING_YET)
    expect(page, name).not.toMatch(COMMAND)
  }
  await letGo()
  expect(await text(Now)).not.toContain(FETCHING)
})

test('each source is shown as soon as it is fetched, on the page that is open', async () => {
  // The page asks again by itself; only its waiting is made short.
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const { holdAt, text } = await openPreview()
  const letGo = await holdAt(MILESTONES_URL)
  const ideas = await text(Ideas)
  expect(ideas).toContain('Tummy games')
  expect(ideas).toContain(FETCHING)

  expect(await text(Milestones)).not.toContain('Wave')
  await letGo()
  await vi.advanceTimersByTimeAsync(5000)
  expect(await screen.findByRole('heading', { name: 'Wave 6 months Wiggl' })).toBeTruthy()
  // The made-up ticks come with them.
  expect(await screen.findByText(/^3 done/)).toBeTruthy()
  expect(screen.queryByRole('status')).toBeNull()
})

test('content that arrives leaves alone what is typed in a form', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const { holdAt, ask } = await openPreview()
  const letGo = await holdAt(MILESTONES_URL)
  await showPage(NewMemory, ask, '/memories/new')
  expect(screen.queryByRole('status')).toBeNull()
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Typed' } })
  await letGo()
  await vi.advanceTimersByTimeAsync(5000)
  expect(await screen.findByRole('option', { name: 'Wave 6 months Wiggl' })).toBeTruthy()
  expect(screen.getByLabelText<HTMLInputElement>('Title').value).toBe('Typed')

  const { requests } = await showPage(Settings, ask)
  expect(requests).toEqual(['GET /api/profile'])
})

test('a restart shows all of the last content while it fetches again', async () => {
  const first = await openPreview()
  await first.fetchAll()
  const { holdAt, text } = await openPreview(first.context.dataDir)
  await holdAt(MILESTONES_URL) // the first source has been saved again by now
  expect(await text(Milestones)).toContain('Wave 6 months')
  expect(await text(Ideas)).toContain('Tummy games')
})

describe('failures', () => {
  test('when every source fails, the screens say so and work', async () => {
    const { fetchAll, text } = await openPreview()
    await fetchAll({ [NHS_URL]: 500, [MILESTONES_URL]: new Error('no network') })
    for (const [name, Page] of MAIN) {
      expect(await text(Page), name).toContain(NOTHING_YET)
      expect(screen.getByRole('status').textContent, name).toBe(`Could not fetch from: ${NHS_SITE.name}; Second source. ${TRY_AGAIN}`)
    }
  })

  test('when one source fails, it is named and the others are shown', async () => {
    const { fetchAll, text } = await openPreview()
    await fetchAll({ [NHS_URL]: 500 })
    expect(await text(Milestones)).toContain('Wave 6 months')
    expect(await text(Ideas)).toContain('Humming time')
    expect(screen.getByRole('status').textContent).toBe(`Could not fetch from: ${NHS_SITE.name}. ${TRY_AGAIN}`)
  })

  test('an unexpected error is said, and the app keeps running', async () => {
    vi.spyOn(console, 'error').mockReturnValue()
    vi.spyOn(run, 'update').mockRejectedValue(new Error('made-up'))
    const { fetchAll, text } = await openPreview()
    await fetchAll()
    for (const [name, Page] of MAIN) {
      expect(await text(Page), name).toContain('Fetching from the official health sources failed.')
    }
  })
})

describe('the made-up ticks', () => {
  test('wait for the milestones, and come only once', async () => {
    const { fetchAll, text, ticks, memories, post, context } = await openPreview()
    const linked = async () => (await memories()).map(({ milestoneId }) => milestoneId).filter(Boolean)
    expect([(await ticks()).listed, await linked()]).toEqual([[], []])
    expect(await text(Milestones)).not.toMatch(/\d done/)
    await fetchAll()
    const { listed } = await ticks()
    expect(listed).toHaveLength(3)
    expect(await linked()).toEqual([listed[0]!.id])
    expect(await text(Memories)).toContain('Wave 6 months')
    for (const { id } of context.content.milestones) await post('/api/milestones/untick', { id })
    await fetchAll()
    expect((await ticks()).listed).toEqual([])
  })

  test('are not given to a baby that somebody entered', async () => {
    const { fetchAll, saveProfile, ticks } = await openPreview()
    await saveProfile({ name: 'Changed', birthDate: '', dueDate: '' })
    await fetchAll()
    expect((await ticks()).listed).toEqual([])
  })
})

// Also tests/test_sources.py: test_with_only_what_the_repository_holds_the_four_screens_show_links_and_no_date
test('outside the preview there is no status, no asking again, and every link-only source', async () => {
  const { ask, saveProfile } = await openApp()
  const interval = vi.spyOn(globalThis, 'setInterval')
  for (const birthDate of [null, '2026-07-28']) {
    await saveProfile({ name: '', birthDate, dueDate: null })
    for (const [name, Page] of MAIN) {
      const { container, text } = await showPage(Page, ask)
      expect(text(), name).toContain('Nothing has been fetched from a health source yet. Run node web/scripts/update.ts, then restart the app.')
      expect(screen.queryByRole('status'), name).toBeNull()
      expect(container.querySelector('time'), name).toBeNull()
      for (const link of loadContent(contentDir).links) {
        expect(screen.getByRole('link', { name: `${link.name}: ${link.title}` }).getAttribute('href')).toBe(link.url)
        expect(text()).toContain(`${link.reason} Nothing is fetched from it.`)
      }
    }
  }
  expect(interval.mock.calls.filter(([, wait]) => wait === 5000)).toEqual([])
})

// tests/test_sources.py: test_every_screen_lists_the_sources_of_what_it_shows
test('every page lists the sources of what it shows, once', async () => {
  const { fetchAll, ask, context } = await openPreview()
  await fetchAll()
  const items = [...context.content.milestones, ...context.content.activities]
  for (const [name, Page] of [...MAIN, ['New', NewMemory], ['Settings', Settings]] as [string, ComponentType][]) {
    const { container } = await showPage(Page, ask)
    const [section, ...more] = screen.getAllByRole('heading', { name: 'Sources on this page' }).map((heading) => heading.parentElement!)
    expect(more, name).toEqual([])
    const shown = items.filter(({ title }) => [...container.querySelectorAll('h2, h3, a, option')].some((part) => part.textContent === title))
    expect(shown.length > 0, name).toBe(name !== 'Settings')
    const listed = within(section!).queryAllByRole('link').map((link) => link.getAttribute('href'))
    for (const { source } of shown) {
      expect(listed, name).toContain(source.url)
      for (const words of [source.name, source.attribution, source.licence, source.note]) {
        if (words) expect(section!.textContent, name).toContain(words)
      }
    }
  }
  expect(document.body.textContent).toContain('Nothing on this page comes from a health source.')
})
