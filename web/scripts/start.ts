import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { asksForHelp, HELP, readOptions, toArgs } from '../server/options.ts'

/**
 * The one command: installs what the app needs, builds it and starts it. It needs only Node.
 *
 *     node web/scripts/start.ts [--port PORT] [--data-dir FOLDER] [--host ADDRESS]
 *
 * With PREVIEW=1 it starts the phone preview instead (server/preview-settings.ts).
 * Nothing but Node itself may be imported above, because the packages may not be there yet.
 */

const root = path.resolve(import.meta.dirname, '..')
const { packageManager } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as { packageManager: string }
const wanted = packageManager.replace('pnpm@', '')

// What is installed and built gets neither the code nor the settings of the app.
const { PREVIEW, PREVIEW_CODE, PORT, NODE_ENV, APP_DATA_DIR, ...rest } = process.env
void [PREVIEW, PREVIEW_CODE, PORT, NODE_ENV, APP_DATA_DIR]
// CI: pnpm then never stops to ask.
const env = { ...rest, CI: 'true' }

function run(command: string, args: string[], cwd = root) {
  execFileSync(command, args, { cwd, env, stdio: ['ignore', 'inherit', 'inherit'] })
}

/**
 * The pnpm on this computer if it is the right version, or else one that npm installs, checked
 * against its lock file. Without npm's install scripts its command is not a program that can be
 * started directly, so Node runs what is behind it.
 */
function findPnpm(): string[] {
  const local = [process.execPath, path.join(root, 'tools/pnpm/node_modules/pnpm/bin/pnpm.mjs')]
  for (const [command, ...args] of [['pnpm'], local]) {
    try {
      const version = execFileSync(command!, [...args, '--version'], { cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      if (version.trim() === wanted) return [command!, ...args]
    } catch {
      // Not there.
    }
  }
  run('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], path.join(root, 'tools/pnpm'))
  return local
}

const args = process.argv.slice(2)
if (asksForHelp(args, process.env)) {
  console.log(HELP)
  process.exit()
}
try {
  // First, because this can fail in no time.
  const options = readOptions(args, process.env)
  const [pnpm, ...before] = findPnpm()
  run(pnpm!, [...before, 'install', '--frozen-lockfile', '--ignore-scripts'])
  // Directly: a script of package.json would look for pnpm again.
  run(process.execPath, ['node_modules/@react-router/dev/bin.cjs', 'build'])
  const { start } = await import('../server/start.ts')
  await start(toArgs(options))
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}
