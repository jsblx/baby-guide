import { spawn, type ChildProcess } from 'node:child_process'
import path from 'node:path'
import { isPreview } from '../server/preview-settings.ts'
import { API_PORT, WEB_PORT } from './dev-ports.ts'

// For development: Vite serves the screens and passes /api on to the server, which starts again
// after each change. Options, such as --data-dir, go to the server.
const root = path.resolve(import.meta.dirname, '..')

if (isPreview(process.env)) {
  // Vite hands out source files to anyone, so a preview never runs on it.
  await import('./start.ts')
} else {
  const children: ChildProcess[] = []
  const stop = (code: number) => {
    for (const child of children) child.kill('SIGTERM')
    process.exit(code)
  }
  const run = (command: string, args: string[]) => {
    const child = spawn(command, args, { cwd: root, stdio: 'inherit' })
    child.on('error', (error) => {
      console.error(error.message)
      stop(1)
    })
    child.on('exit', (code) => stop(code ?? 1))
    children.push(child)
  }
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => stop(0))
  run(process.execPath, ['--watch', 'server/main.ts', ...process.argv.slice(2), '--port', String(API_PORT), '--api-only'])
  run(path.join(root, 'node_modules/.bin/react-router'), ['dev'])
  console.log(`Open http://127.0.0.1:${WEB_PORT}`)
}
