import path from 'node:path'
import { parseArgs } from 'node:util'
import { APP_NAME } from '../shared/config.ts'
import { CannotStart, isPreview, readPort, readPreviewSettings } from './preview-settings.ts'

/**
 * The options of the commands in scripts/. This file imports no package, because the commands read
 * them before any is installed.
 */

export const DEFAULT_PORT = 8020
export const HOST = '127.0.0.1' // this computer only: there is no login
export const defaultDataDir = path.resolve(import.meta.dirname, '../data')

export const HELP = `Run ${APP_NAME}.

Options:
  --host ADDRESS     address to listen on (default ${HOST}: this computer only)
  --port PORT        default ${DEFAULT_PORT}
  --data-dir FOLDER  folder for the database (default: APP_DATA_DIR, or else ${defaultDataDir})
  --help             show this`

export const asksForHelp = (args: string[], env: NodeJS.ProcessEnv) => args.includes('--help') && !isPreview(env)

/**
 * The one rule for the data folder, as a full path: --data-dir wins over APP_DATA_DIR; without both it
 * is web/data. A relative folder counts from the folder in which the command is typed, so each command
 * asks this itself, and hands a process that it starts the full path (toArgs).
 */
export const findDataDir = (typed: string | undefined, env: NodeJS.ProcessEnv) =>
  path.resolve(typed || env.APP_DATA_DIR || defaultDataDir)

export function readOptions(args: string[], env: NodeJS.ProcessEnv) {
  // Wins over every option and APP_DATA_DIR: a preview never opens real data.
  if (isPreview(env)) return { ...readPreviewSettings(env), host: HOST, preview: true, apiOnly: false }
  const { values } = parseArgs({
    args,
    options: {
      host: { type: 'string', default: HOST },
      port: { type: 'string', default: String(DEFAULT_PORT) },
      'data-dir': { type: 'string' },
      'api-only': { type: 'boolean', default: false },
    },
  })
  const port = readPort(values.port)
  if (!port) throw new CannotStart('--port must be a port number.')
  // Without an address the server would listen on every one there is.
  if (!values.host.trim()) throw new CannotStart('--host must be an address.')
  return { host: values.host, port, dataDir: findDataDir(values['data-dir'], env), preview: false, apiOnly: values['api-only'] }
}

/** The arguments that give the server these options, wherever it runs. */
export const toArgs = ({ host, port, dataDir, apiOnly }: Omit<ReturnType<typeof readOptions>, 'preview'>) => [
  '--host', host, '--port', String(port), '--data-dir', dataDir, ...(apiOnly ? ['--api-only'] : []),
]
