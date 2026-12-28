import { readFileSync } from 'node:fs'
import path from 'node:path'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { ContentAnswer, FetchStatus } from '../shared/content.ts'
import { cspHash, type Gate } from './gate.ts'
import { loadProfile, readProfile, saveProfile, withAge } from './profile.ts'
import { refusal } from './requests.ts'
import type { Screen, ServerContext } from './screens.ts'

const MAX_BODY = 20 * 1024 * 1024 // room for a photo from a phone
const MAX_FORM = 4096 // nobody has signed in yet, so read no more than a code needs

export interface AppOptions extends ServerContext {
  screens: Screen[]
  /** Folder with the built client. Left out in development, where Vite serves it. */
  clientDir?: string
  /** The preview's door. Without it there is no sign-in. */
  gate?: Gate
  /** Answers under any name: the app was opened to the network with --host. Otherwise only this computer is answered. */
  anyHost?: boolean
  /** How the preview's fetching is going. Changed in place while it runs. */
  fetching?: FetchStatus
}

/** Scripts and styles come from files, except for the few scripts that the build puts into the page. */
function pagePolicy(clientDir?: string) {
  const page = clientDir ? readFileSync(path.join(clientDir, 'index.html'), 'utf8') : ''
  const inline = [...page.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(([, text]) => cspHash(text!))
  return (
    `default-src 'self'; script-src ${["'self'", ...inline].join(' ')}; img-src 'self' data: blob:; ` +
    "media-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
  )
}

/** No page has such an address. It asks for a file that is not there, or for one outside the folder. */
const NOT_A_PAGE = /[.\\]|%(?:00|2e|2f|5c)/i

export function createApp({ screens, clientDir, gate, anyHost, fetching, ...context }: AppOptions) {
  const { db, content, today } = context
  const app = new Hono()
  const policy = pagePolicy(clientDir)

  app.onError((error, c) => {
    console.error(`${c.req.method} ${c.req.path} failed:`, error)
    return c.json({ error: 'Something went wrong' }, 500)
  })
  app.notFound((c) => c.json({ error: 'Page not found' }, 404))

  app.use(async (c, next) => {
    await next()
    if (!c.res.headers.has('Content-Security-Policy')) c.header('Content-Security-Policy', policy)
    c.header('X-Content-Type-Options', 'nosniff')
    // Not "no-referrer": that makes browsers send "Origin: null" on form posts.
    c.header('Referrer-Policy', 'same-origin')
    c.header('Cache-Control', 'no-store')
  })

  // The order of the next three matters: nothing below them is reached by a request they stop.
  app.use(async (c, next) => {
    const why = refusal(c, gate !== undefined, anyHost)
    return why ? c.text(why, 403) : next()
  })

  const tooLarge = (c: Context) => c.json({ error: 'That is too large' }, 413)
  if (gate) {
    // Also answers when signed in already: a double tap on the form's button.
    app.post('/', bodyLimit({ maxSize: MAX_FORM, onError: tooLarge }), (c) => gate.signIn(c))
    app.use((c, next) => (gate.isSignedIn(c) ? next() : Promise.resolve(gate.form(c))))
  }

  app.use(bodyLimit({ maxSize: MAX_BODY, onError: tooLarge }))

  app.get('/api/profile', (c) => c.json(withAge(loadProfile(db), today())))
  app.put('/api/profile', async (c) => {
    const read = readProfile(await c.req.json().catch(() => null), today())
    if ('errors' in read) return c.json({ error: read.errors.join(' ') }, 400)
    saveProfile(db, read.profile)
    return c.json(withAge(read.profile, today()))
  })
  app.get('/api/content', (c) => c.json<ContentAnswer>({ ...content, ...(fetching && { fetching }) }))

  for (const { name, server } of screens) {
    const api = new Hono()
    server.addRoutes?.(api, context)
    app.route(`/api/${name}`, api)
  }

  // Without these, an unknown address there would fall through to the page with status 200.
  app.all('/api/*', (c) => c.notFound())
  if (clientDir) {
    app.use(serveStatic({ root: clientDir }))
    app.get('/assets/*', (c) => c.notFound())
    app.get('*', (c, next) => (NOT_A_PAGE.test(c.req.path) ? Promise.resolve(c.notFound()) : next()))
    app.get('*', serveStatic({ root: clientDir, path: 'index.html' }))
  }
  return app
}
