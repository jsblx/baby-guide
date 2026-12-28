// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { addExamples } from '../../../server/examples.ts'
import { fetchSources, newStatus, TRY_AGAIN } from '../../../server/preview-fetch.ts'
import { Fetcher } from '../../../update/fetch.ts'
import * as run from '../../../update/run.ts'
import { fakeWeb, MILESTONES_URL, NHS_SITE, NHS_URL, PREVIEW_PAGES, PREVIEW_SITES } from '../update-pages.ts'
import { only, openCase, type Case, type Shown } from './support.tsx'

// The preview fills itself with content. The pages are the made-up samples of the updater's tests;
// nothing touches the network.

const SCREENS = ['/now', '/milestones', '/ideas']
const MAIN = [...SCREENS, '/memories']
const FETCHING = 'Fetching milestones and ideas from official health sources'
const COMMAND = /app\.update|update\.ts/

type Send = ReturnType<typeof fakeWeb>['send']
type Pages = Parameters<typeof fakeWeb>[0]
const web = (pages: Pages = {}) => fakeWeb({ ...PREVIEW_PAGES, ...pages }).send
const hasStatus = ({ body }: Shown) => body.querySelector('[role=status]') !== null

describe('FetchTest', () => {
  let app: Case
  let status: ReturnType<typeof newStatus>

  /** The preview on a data folder, before it fetches. */
  const open = async (dataDir?: string) => {
    status = newStatus()
    app = await openCase({ fetching: status }, dataDir)
  }
  beforeEach(async () => {
    await open()
    addExamples(app.now().context, app.now().screens)
  })

  const startFetch = (send: Send) => {
    Object.assign(status, newStatus())
    const fetcher = new Fetcher({ send, sleep: () => Promise.resolve() })
    return fetchSources(app.now().context, app.now().screens, status, { sites: PREVIEW_SITES, fetcher, say: () => undefined })
  }
  const fetchAll = async (send = web()) => {
    await startFetch(send)
    expect(status.running).toBe(false)
  }
  /** Fetches up to this address, and waits there until the function that is given back is called. */
  const hold = async (address: string) => {
    let letGo = () => {}
    const go = new Promise<void>((resolve) => (letGo = resolve))
    let arrive = () => {}
    const reached = new Promise<void>((resolve) => (arrive = resolve))
    const send = web()
    const done = startFetch(async (url) => {
      if (url === address) {
        arrive()
        await go
      }
      return send(url)
    })
    const finish = () => {
      letGo()
      return done
    }
    // Before the database is closed.
    onTestFinished(finish)
    await reached
    return finish
  }

  test('test_every_screen_has_content_for_the_baby_without_a_restart', async () => {
    await fetchAll()
    const now = (await app.page('/now')).text
    expect(now).toContain('6 months, ')
    expect(now).toContain('Wave 6 months')
    expect(now).toContain('Spoon in a tin')
    expect(now).not.toContain('No milestones are listed for exactly this age')
    expect((await app.page('/milestones')).text).toContain('Wave 8 months')
    expect((await app.page('/ideas')).text).toContain('Humming time')
    for (const address of MAIN) {
      const page = await app.page(address)
      expect(hasStatus(page), address).toBe(false)
      expect(page.text, address).not.toMatch(/nothing from a health source/)
      expect(page.asksAgain, address).toBe(false)
    }
  })

  test('test_the_app_answers_while_fetching_and_says_so', async () => {
    const letGo = await hold(NHS_URL)
    for (const address of MAIN) {
      const page = await app.page(address)
      expect(only(page.body, '[role=status]').textContent, address).toContain(FETCHING)
      expect(page.text, address).toContain('nothing from a health source to show here yet')
      expect(page.text, address).not.toMatch(COMMAND)
      expect(page.asksAgain, address).toBe(true)
    }
    await letGo()
    expect((await app.page('/now')).text).not.toContain(FETCHING)
  })

  test('test_a_page_with_a_form_never_reloads_by_itself', async () => {
    // What arrives is put into the open page here. So what must hold is that the form stays as it was typed.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    onTestFinished(() => void vi.useRealTimers())
    for (const [address, label] of [
      ['/settings', "Baby's name (optional)"], ['/memories/new', 'Title'], ['/memories/1/edit', 'Title'],
    ] as const) {
      const letGo = await hold(NHS_URL)
      expect((await app.ask('GET', address)).headers.get('Refresh'), address).toBeNull()
      await app.page(address)
      const field = screen.getByLabelText(label)
      fireEvent.change(field, { target: { value: 'Typed' } })
      await letGo()
      await vi.advanceTimersByTimeAsync(6000)
      expect(screen.getByLabelText(label), address).toBe(field)
      expect((field as HTMLInputElement).value, address).toBe('Typed')
    }
  })

  test('test_each_source_is_shown_as_soon_as_it_is_fetched', async () => {
    await hold(MILESTONES_URL)
    expect((await app.page('/ideas')).text).toContain('Tummy games')
    expect((await app.page('/ideas')).text).toContain(FETCHING)
    expect((await app.page('/milestones')).text).not.toContain('Wave')
  })

  test('test_a_restart_shows_all_of_the_last_content_while_it_fetches_again', async () => {
    await fetchAll()
    await open(app.dataDir)
    await hold(MILESTONES_URL) // the first source has been saved again by now
    expect((await app.page('/milestones')).text).toContain('Wave 6 months')
    expect((await app.page('/ideas')).text).toContain('Tummy games')
  })

  test('test_when_every_source_fails_the_screens_say_so_and_work', async () => {
    await fetchAll(web({ [NHS_URL]: 500, [MILESTONES_URL]: new Error('no network') }))
    for (const address of MAIN) {
      const page = await app.page(address)
      expect(page.text, address).toContain(`Could not fetch from: ${NHS_SITE.name}; Second source.`)
      expect(page.text, address).toContain(TRY_AGAIN)
      expect(page.text, address).not.toContain(FETCHING)
      expect(page.asksAgain, address).toBe(false)
    }
  })

  test('test_when_one_source_fails_it_is_named_and_the_other_shown', async () => {
    await fetchAll(web({ [NHS_URL]: 500 }))
    const { text } = await app.page('/milestones')
    expect(text).toContain(`Could not fetch from: ${NHS_SITE.name}. ${TRY_AGAIN}`)
    expect(text).toContain('Wave 6 months')
  })

  test('test_an_unexpected_error_is_said_and_the_app_keeps_running', async () => {
    const mocks = [vi.spyOn(console, 'error').mockReturnValue(), vi.spyOn(run, 'update').mockRejectedValue(new Error('made-up'))]
    onTestFinished(() => mocks.forEach((mock) => mock.mockRestore()))
    await fetchAll()
    for (const address of MAIN) {
      expect((await app.page(address)).text, address).toContain('Fetching from the official health sources failed.')
    }
  })

  test('test_the_made_up_ticks_come_with_the_milestones_and_only_once', async () => {
    expect((await app.page('/milestones')).text).not.toContain(' done')
    await fetchAll()
    expect((await app.page('/milestones')).text).toContain('3 done')
    expect((await app.page('/memories')).text).toContain('Wave 6 months') // the linked memory
    for (const { id } of app.now().context.content.milestones) await app.untick(id)
    await fetchAll()
    expect((await app.page('/milestones')).text).toContain('0 done')
  })

  test('test_a_changed_baby_gets_no_made_up_ticks', async () => {
    await app.settings({ name: 'Changed' })
    await fetchAll()
    expect((await app.page('/milestones')).text).toContain('0 done')
  })

  test('test_without_the_preview_there_is_no_status_and_no_reload', async () => {
    const plain = await openCase()
    for (const address of SCREENS) {
      const page = await plain.page(address)
      expect(page.text, address).toContain('Run node web/scripts/update.ts, then restart the app.')
      expect(hasStatus(page), address).toBe(false)
      expect(page.asksAgain, address).toBe(false)
    }
  })
})
