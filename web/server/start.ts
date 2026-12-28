import { lookup } from 'node:dns/promises'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { serve, type ServerType } from '@hono/node-server'
import { APP_NAME } from '../shared/config.ts'
import { today } from '../shared/dates.ts'
import { createApp } from './app.ts'
import { contentDir, loadContent } from './content.ts'
import { CORE_FEATURE, coreMigrations, migrate, openDatabase } from './database.ts'
import { addExamples } from './examples.ts'
import { createGate } from './gate.ts'
import { DEFAULT_PORT, defaultDataDir, HELP, readOptions } from './options.ts'
import { fetchSources, newStatus, type Sources } from './preview-fetch.ts'
import { CannotStart } from './preview-settings.ts'
import { findScreens, type ServerContext } from './screens.ts'

const root = path.resolve(import.meta.dirname, '..')
const pythonDataDir = path.resolve(root, '../data')

export { DEFAULT_PORT, defaultDataDir, HELP, readOptions }

/** The database file is the one of the earlier Python app too: app.db in the data folder. */
export const databaseFile = (dataDir: string) => path.join(dataDir, 'app.db')

/**
 * Deletes the database an earlier preview kept, so this start makes its made-up data anew.
 * Only for the preview's own folder.
 */
function forgetPreviewData(dataDir: string) {
  // Also SQLite's side files: a left-over journal would be played into the new database.
  for (const suffix of ['', '-journal', '-wal', '-shm']) rmSync(databaseFile(dataDir) + suffix, { force: true })
}

/** Opens a data folder, a new one or one that this app or the earlier Python app made. */
export async function openData(dataDir: string, today: () => string) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  const content = loadContent(contentDir, path.join(dataDir, 'content'))
  const screens = await findScreens()
  const db = openDatabase(databaseFile(dataDir))
  migrate(db, [{ name: CORE_FEATURE, migrations: coreMigrations }, ...screens])
  const context: ServerContext = { db, content, dataDir, today }
  return { context, screens }
}

interface StartOptions {
  /** Folder with the built client. */
  buildDir?: string
  /** What the preview fetches. */
  sources?: Sources
}

/**
 * Starts the server and gives it back once it listens. Options: those in HELP, and --api-only for
 * development.
 */
export async function start(
  args: string[],
  env = process.env,
  { buildDir = path.join(root, 'build/client'), sources }: StartOptions = {},
): Promise<ServerType> {
  const { host, port, dataDir, code, apiOnly } = readOptions(args, env)
  // What a name stands for decides whether this is only this computer, not how it is written.
  const { address: hostname } = await lookup(host)
  const isLocal = hostname === '::1' || hostname.startsWith('127.')
  const clientDir = apiOnly ? undefined : buildDir
  if (clientDir && !existsSync(path.join(clientDir, 'index.html'))) {
    throw new CannotStart('The app is not built yet. Run "node scripts/start.ts", which installs, builds and starts it.')
  }
  if (code) forgetPreviewData(dataDir)
  const isNew = !existsSync(databaseFile(dataDir))
  const { context, screens } = await openData(dataDir, today)
  if (code) addExamples(context, screens)

  const preview = code ? { gate: createGate(code, port), fetching: newStatus() } : undefined
  const app = createApp({ ...context, screens, clientDir, anyHost: !isLocal, ...preview })
  return new Promise((resolve) => {
    const server = serve({ fetch: app.fetch, hostname, port }, (info: AddressInfo) => {
      // The address it really listens on, not the one that was asked for.
      const address = info.address.includes(':') ? `[${info.address}]` : info.address
      console.log(`${APP_NAME} is running at http://${address}:${info.port}`)
      if (!isLocal) {
        console.log('Warning: there is no login. Anyone who can reach this address can see and change the data.')
      }
      console.log(`Data is kept in ${dataDir}`)
      if (!code && isNew && dataDir === defaultDataDir && existsSync(databaseFile(pythonDataDir))) {
        console.log(`The Python app has data in ${pythonDataDir}. To use it here, add: --data-dir "${pythonDataDir}"`)
      }
      if (preview) void fetchSources(context, screens, preview.fetching, sources)
      resolve(server)
    })
    server.on('error', (error: Error) => {
      console.error(`Not started: ${error.message}`)
      process.exit(1)
    })
  })
}
