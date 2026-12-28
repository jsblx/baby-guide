import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, onTestFinished, test } from 'vitest'
import { CLIENT_NAME, FetchError, send, SiteRefused } from '../../update/fetch.ts'
import { Robots } from '../../update/robots.ts'
import { ACTIVITIES_PAGE, ACTIVITIES_URL, answer, fakeWeb, MILESTONES_URL } from './update-pages.ts'

const URL_ = 'https://health.example/page/'
const ROBOTS = 'https://health.example/robots.txt'
const robots = (text: string) => answer(200, { 'Content-Type': 'text/plain' }, text)

test('robots rules are obeyed', async () => {
  const { fetcher, asked } = fakeWeb({ [ROBOTS]: robots('User-agent: *\nDisallow: /page/\n') })
  await expect(fetcher.page(URL_)).rejects.toThrow(/robots\.txt disallows/)
  await expect(fetcher.page(URL_)).rejects.toThrow(SiteRefused)
  expect(asked).toEqual([ROBOTS])
})

test.each<[string, string, Record<string, boolean>]>([
  ['nothing', '', { '/a': true }],
  ['an empty rule', 'User-agent: *\nDisallow:', { '/a': true }],
  ['everything', 'User-agent: *\nDisallow: /', { '/a': false }],
  ['the longest rule decides', 'User-agent: *\nDisallow: /a\nAllow: /a/b', { '/a/c': false, '/a/b/c': true, '/b': true }],
  ['allowing wins a tie', 'User-agent: *\nDisallow: /a\nAllow: /a', { '/a': true }],
  ['* and $', 'User-agent: *\nDisallow: /*.pdf$\nDisallow: /*?q=', { '/a.pdf': false, '/a.pdf.html': true, '/a?q=1': false }],
  ['a group of our own', 'User-agent: *\nDisallow: /a\n\nUser-agent: Content-Updater\nDisallow: /b', { '/a': true, '/b': false }],
  ['agents that share a group', 'User-agent: other\nUser-agent: *\nCrawl-delay: 1\nDisallow: /a # why', { '/a': false }],
  ['another program', 'User-agent: other\nDisallow: /', { '/a': true }],
  ['two groups for all', 'User-agent: *\nDisallow: /a\nUser-agent: x\nDisallow: /\nUser-agent: *\nDisallow: /b', { '/a': false, '/b': false, '/c': true }],
  ['one spelling of a path', 'User-agent: *\nDisallow: /%7Ea/é', { '/~a/%c3%a9': false }],
])('robots.txt: %s', (_, text, paths) => {
  const rules = new Robots(text, CLIENT_NAME)
  expect(Object.fromEntries(Object.keys(paths).map((path) => [path, rules.allows(`https://x.example${path}`)]))).toEqual(paths)
})

test('requests are spaced out, by more if the site asks for it', async () => {
  const slow = fakeWeb({ [ROBOTS]: robots('User-agent: *\nCrawl-delay: 20\n') })
  await slow.fetcher.page(MILESTONES_URL)
  await slow.fetcher.page(ACTIVITIES_URL)
  expect(slow.pauses).toEqual([20, 20])
  const usual = fakeWeb()
  await usual.fetcher.page(MILESTONES_URL)
  expect(usual.pauses).toEqual([5])
})

test.each([401, 403, 429])('a site that refuses with %d is not asked again', async (status) => {
  const { fetcher, asked } = fakeWeb({ [URL_]: status })
  for (const url of [URL_, ACTIVITIES_URL]) await expect(fetcher.page(url)).rejects.toThrow(`HTTP ${status}`)
  expect(asked).toEqual([ROBOTS, URL_])
})

test('unknown rules mean that no page is fetched', async () => {
  const { fetcher, asked } = fakeWeb({ [ROBOTS]: 503 })
  await expect(fetcher.page(URL_)).rejects.toThrow('rules are unknown')
  expect(asked).toEqual([ROBOTS])
})

test('redirects stay on the site', async () => {
  const away = fakeWeb({ [URL_]: answer(301, { Location: 'https://elsewhere.example/' }) })
  await expect(away.fetcher.page(URL_)).rejects.toThrow('not followed')
  expect(away.asked).not.toContain('https://elsewhere.example/')
  const within = fakeWeb({ [URL_]: answer(301, { Location: '/activities/' }) })
  expect(await within.fetcher.page(URL_)).toBe(ACTIVITIES_PAGE)
  const around = fakeWeb({
    [URL_]: answer(302, { Location: '/other/' }),
    'https://health.example/other/': answer(302, { Location: '/page/' }),
  })
  await expect(around.fetcher.page(URL_)).rejects.toThrow('too many redirects')
})

test('what is not a whole web page is refused', async () => {
  const html = { 'Content-Type': 'text/html' }
  for (const [page, reason] of [
    [answer(200, { 'Content-Type': 'application/pdf' }, '</html>'), 'is not a web page'],
    [answer(200, html, '<html><body>cut'), 'arrived incomplete'],
    [answer(200, html, `${' '.repeat(5 * 1024 * 1024)}</html>`), 'is too large'],
  ] as const) {
    await expect(fakeWeb({ [URL_]: page }).fetcher.page(URL_)).rejects.toThrow(reason)
  }
  await expect(fakeWeb({ [URL_]: new Error('down') }).fetcher.page(URL_)).rejects.toThrow(FetchError)
})

test('a request gives a generic name and does not follow a redirect', async () => {
  const seen: (string | undefined)[] = []
  const server = createServer((request, response) => {
    seen.push(request.url, request.headers['user-agent'])
    if (request.url === '/moved') response.writeHead(302, { Location: '/page' }).end('moved')
    else response.writeHead(200, { 'Content-Type': 'text/html' }).end('<p>é</p>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  onTestFinished(() => void server.close())
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const moved = await send(`${origin}/moved`)
  expect([moved.status, moved.headers.get('Location'), moved.body.length]).toEqual([302, '/page', 0])
  expect(new TextDecoder().decode((await send(`${origin}/page`)).body)).toBe('<p>é</p>')
  expect(seen).toEqual(['/moved', 'content-updater/1.0', '/page', 'content-updater/1.0'])
})
