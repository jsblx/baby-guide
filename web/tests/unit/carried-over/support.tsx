import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { cleanup, render, waitFor } from '@testing-library/react'
import type { ComponentType } from 'react'
import { createRoutesStub } from 'react-router'
import { afterEach, expect, vi } from 'vitest'
import Root, { Layout, meta as rootMeta } from '../../../app/root.tsx'
import routes from '../../../app/routes.ts'
import type { AppOptions } from '../../../server/app.ts'
import { addMonths } from '../../../shared/dates.ts'
import type { TestContent } from '../open-page.tsx'
import { makeBuild, raw } from '../real-server.ts'
import { openApp, TODAY } from '../test-app.ts'
import { tempFolder } from '../temp-folder.ts'

/**
 * For the tests that were carried over from the Python app, which this app replaced. Each of them has
 * the name of the Python test it came from, its data and its assertions, in the same order. What the
 * Python app answered as a page is here the page that a browser shows, on the real server; what it took
 * as a form is a request to the API.
 */

/** Made-up placeholders, labelled as samples. The app itself ships none. */
const SAMPLES = path.resolve(import.meta.dirname, '../../samples/sample.json')
/** How often a page asks for the content while a preview fetches it (app/data/content.ts). */
const ASK_AGAIN = 5000

export const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' }

export type Ask = (method: string, address: string, headers?: Record<string, string>, body?: string) => Promise<Response>

/** Asks a server that really listens, with these headers on every request. */
export const overHttp =
  (port: number, always: Record<string, string> = {}): Ask =>
  async (method, address, headers = {}, body = '') => {
    const answer = await raw(port, address, { method, headers: { ...always, ...headers }, body })
    const isEmpty = [204, 304].includes(answer.status)
    return new Response(isEmpty ? null : answer.body, { status: answer.status, headers: answer.headers as Record<string, string> })
  }

const pages = import.meta.glob<{ default: ComponentType; meta?: () => { title: string }[] }>('../../../app/**/*.tsx')

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

/** A page as it is shown, all of it: the title, the header, the bar and the screen. */
export interface Shown {
  /** Without the scripts, which are no part of what is shown. */
  html: string
  text: string
  /** A copy that stays when the next page is opened. What is chosen in a form is only in `document`. */
  body: HTMLElement
  title: string
  /** Whether the page asks for the content again by itself. */
  asksAgain: boolean
}

/** Opens a page of the app on this server, and waits until it has loaded. */
export async function showAt(ask: Ask, address: string): Promise<Shown> {
  cleanup()
  // jsdom has no layout, so no scrolling either.
  Element.prototype.scrollIntoView = () => undefined
  vi.stubGlobal('scrollTo', () => undefined)
  vi.stubGlobal('fetch', (url: string, { method, headers, body }: RequestInit) =>
    // The server cannot read the FormData of jsdom. Without files, a form can be sent like this too.
    body instanceof FormData
      ? ask(method!, url, FORM, new URLSearchParams([...body] as [string, string][]).toString())
      : ask(method!, url, headers as Record<string, string> | undefined, body as string | undefined),
  )
  const interval = vi.spyOn(globalThis, 'setInterval')
  const children = await Promise.all(
    routes.map(async ({ path: route, file, index }) => {
      const page = await pages[`../../../app/${file}`]!()
      return { id: file, Component: page.default, meta: page.meta, ...(index ? { index: true as const } : { path: route }) }
    }),
  )
  const Whole = () => <Layout><Root /></Layout>
  const Stub = createRoutesStub([{ id: 'root', path: '/', Component: Whole, meta: rootMeta, children }])
  render(<Stub initialEntries={[address]} />, { container: document })
  const loaded = /Sources on this page|That memory no longer exists|There is no page at this address/
  await waitFor(() => expect(document.querySelector('main')?.textContent).toMatch(loaded))
  const asksAgain = interval.mock.calls.some(([, wait]) => wait === ASK_AGAIN)
  interval.mockRestore()
  const body = document.body.cloneNode(true) as HTMLElement
  for (const script of body.querySelectorAll('script')) script.remove()
  return { html: body.innerHTML, text: body.textContent, body, title: document.title, asksAgain }
}

export interface Settings {
  name?: string
  birthDate?: string
  dueDate?: string
}

/** The app on a data folder of the test's own. */
export async function openCase(options: Partial<AppOptions> = {}, dataDir = path.join(tempFolder(), 'data')) {
  const clientDir = makeBuild()
  const open = () => openApp(dataDir, { clientDir, ...options })
  let opened = await open()
  const contentFile = path.join(dataDir, 'content/test.json')
  const ask: Ask = (...what) => opened.ask(...what)
  const sendJson = (method: string, address: string, body: object) =>
    ask(method, address, { 'Content-Type': 'application/json' }, JSON.stringify(body))
  const sendForm = (method: string, address: string, fields: object) =>
    ask(method, address, FORM, new URLSearchParams(Object.entries(fields)).toString())
  const restart = async () => {
    opened = await open()
  }
  const settings = ({ name = '', birthDate = '', dueDate = '' }: Settings = {}) =>
    sendJson('PUT', '/api/profile', { name, birthDate, dueDate })

  return {
    dataDir,
    ask,
    sendJson,
    sendForm,
    get: <T,>(address: string) => opened.get<T>(address),
    /** Of the app as it was opened last. */
    now: () => opened,
    restart,
    /** Starts again with this content instead of what there was; "samples" are the made-up placeholders. */
    use: async (content: TestContent | 'samples') => {
      mkdirSync(path.dirname(contentFile), { recursive: true })
      if (content === 'samples') copyFileSync(SAMPLES, contentFile)
      else writeFileSync(contentFile, JSON.stringify({ format: 1, ...content }))
      await restart()
    },
    useNothing: async () => {
      rmSync(contentFile, { force: true })
      await restart()
    },
    settings,
    born: (months: number, name = 'Sam') => settings({ name, birthDate: addMonths(TODAY, -months) }),
    tick: (id: string) => sendJson('POST', '/api/milestones/tick', { id }),
    untick: (id: string) => sendJson('POST', '/api/milestones/untick', { id }),
    /** The page at this address, which the server must have answered with status 200. */
    page: async (address: string) => {
      expect((await ask('GET', address)).status, address).toBe(200)
      return showAt(ask, address)
    },
  }
}

export type Case = Awaited<ReturnType<typeof openCase>>

/** The one element that a selector finds, of which there must be one. */
export function only(root: ParentNode, selector: string): HTMLElement {
  const found = root.querySelectorAll<HTMLElement>(selector)
  expect(found, selector).toHaveLength(1)
  return found[0]!
}

/** The part of a page under a heading that starts with this text: the section or box the heading is in. */
export function under(root: ParentNode, heading: string): HTMLElement {
  const found = [...root.querySelectorAll('h1, h2, h3')].filter((element) => element.textContent.startsWith(heading))
  expect(found, heading).toHaveLength(1)
  return found[0]!.parentElement!
}

export const hrefs = (root: ParentNode) => [...root.querySelectorAll('a')].map((link) => link.getAttribute('href'))

/** The attributes of a link that opens outside the app, all of them. */
export const outside = (href: string) => ({ href, rel: 'noopener noreferrer', target: '_blank' })
export const attributes = (element: Element) => Object.fromEntries([...element.attributes].map(({ name, value }) => [name, value]))

/** The link with exactly this text; there must be one. */
export function linkNamed(root: ParentNode, name: string): HTMLAnchorElement {
  const found = [...root.querySelectorAll('a')].filter((link) => link.textContent === name)
  expect(found, name).toHaveLength(1)
  return found[0]!
}

/** A fetch date as it is shown: the day in words, with the same day for machines. */
export const fetchedOn = (root: ParentNode, day: string, words: string) =>
  [...root.querySelectorAll('time')].some(
    (time) =>
      time.getAttribute('datetime') === day &&
      time.textContent === words &&
      time.previousSibling?.textContent?.endsWith('fetched ') === true,
  )

