import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { DatabaseSync } from 'node:sqlite'
import type { Hono } from 'hono'
import type { Content, Milestone } from '../shared/content.ts'
import type { Profile } from '../shared/profile.ts'
import { CORE_FEATURE } from './database.ts'

/**
 * The screens, as the server sees them. Each folder in app/screens/ is one screen and is found by
 * itself, here and in the client, so adding or changing one needs no edit of a shared file:
 *
 *     app/screens/<name>/
 *         screen.tsx         its title, order and icon (app/components/screens.ts)
 *         page.tsx           the page at /<name>; page.$id.edit.tsx is /<name>/:id/edit (app/routes.ts)
 *         api.server.ts      optional: its routes under /api/<name>, and its made-up preview data
 *         migrations/        optional: its numbered SQL files (server/database.ts)
 *
 * An api.server.ts looks like this. The database is synchronous; use inTransaction() for a change
 * of more than one statement. What it imports besides types must have its .ts ending.
 *
 *     export default {
 *       addRoutes(api, { db, today }) {
 *         api.post('/entries', async (c) => { ... })     // POST /api/<name>/entries
 *       },
 *     } satisfies ScreenServer
 */

export interface ServerContext {
  db: DatabaseSync
  /** Read its lists anew for each request: in the preview they are replaced as the sources arrive. */
  content: Content
  /** Where personal data goes. Keep uploaded files under this folder. */
  dataDir: string
  /** The day by the clock of this computer, YYYY-MM-DD. */
  today: () => string
}

export interface ScreenServer {
  addRoutes?: (api: Hono, context: ServerContext) => void
  /**
   * Made-up data for the preview, clearly worded as such. Runs once for a preview database, in a
   * transaction. Add nothing if there are records already: they may come from an older preview.
   */
  addExamples?: (context: ServerContext & { profile: Profile }) => void
  /**
   * More of it, about the milestones that the made-up baby has reached, youngest age first. Runs once
   * too, but only when there are any: at the start, or later when the preview has fetched them.
   */
  addMilestoneExamples?: (context: ServerContext, reached: Milestone[]) => void
}

export interface Screen {
  name: string
  migrations: string
  server: ScreenServer
}

export const screensDir = path.resolve(import.meta.dirname, '../app/screens')

/** Used by the server itself, as a feature or as an address. */
const RESERVED = [CORE_FEATURE, 'api', 'assets', 'content', 'profile']

export async function findScreens(folder = screensDir): Promise<Screen[]> {
  const names = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
  return Promise.all(
    names.map(async (name) => {
      if (!/^[a-z][a-z0-9-]*$/.test(name) || RESERVED.includes(name)) {
        throw new Error(`A screen cannot be called ${JSON.stringify(name)}.`)
      }
      const file = path.join(folder, name, 'api.server.ts')
      const server = existsSync(file)
        ? ((await import(pathToFileURL(file).href)) as { default: ScreenServer }).default
        : {}
      return { name, migrations: path.join(folder, name, 'migrations'), server }
    }),
  )
}
