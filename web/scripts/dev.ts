import { spawn, type ChildProcess } from 'node:child_process'
import path from 'node:path'
import { asksForHelp, HELP, readOptions, toArgs } from '../server/options.ts'
import { isPreview } from '../server/preview-settings.ts'
import { API_PORT, WEB_PORT } from './dev-ports.ts'

// For development: Vite serves the screens and passes /api on to the server, which starts again
// after each change. Options go to the server. It runs in another folder than the one this is typed in,
// so it gets the data folder as a full path.
const root = path.resolve(import.meta.dirname, '..')
const { APP_DATA_DIR, ...env } = process.env
void APP_DATA_DIR

const typed = process.argv.slice(2)

function readTyped() {
  try {
    return readOptions(typed, process.env)
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  }
}

if (isPreview(process.env)) {
  // Vite hands out source files to anyone, so a preview never runs on it.
  await import('./start.ts')
} else if (asksForHelp(typed, process.env)) {
  console.log(HELP)
} else {
  const options = readTyped()
  const children: ChildProcess[] = []
  const stop = (code: number) => {
    for (const child of children) child.kill('SIGTERM')
    process.exit(code)
  }
  const run = (command: string, args: string[]) => {
    const child = spawn(command, args, { cwd: root, env, stdio: 'inherit' })
    child.on('error', (error) => {
      console.error(error.message)
      stop(1)
    })
    child.on('exit', (code) => stop(code ?? 1))
    children.push(child)
  }
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => stop(0))
  run(process.execPath, ['--watch', 'server/main.ts', ...toArgs({ ...options, port: API_PORT, apiOnly: true })])
  run(path.join(root, 'node_modules/.bin/react-router'), ['dev'])
  console.log(`Open http://127.0.0.1:${WEB_PORT}`)
}
