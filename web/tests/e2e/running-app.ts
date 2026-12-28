import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { test as base, expect, type Page } from '@playwright/test'

export const web = path.resolve(import.meta.dirname, '../..')
export const CODE = 'test-code-42'
const noSources = pathToFileURL(path.join(import.meta.dirname, 'no-sources.ts')).href

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, '127.0.0.1')
  await new Promise((resolve) => probe.once('listening', resolve))
  const { port } = probe.address() as AddressInfo
  await new Promise((resolve) => probe.close(resolve))
  return port
}

interface StartOptions {
  script?: string
  args?: string[]
  /** With this, the preview is started, with an empty HOME in `folder`. */
  preview?: boolean
}

interface Running {
  origin: string
  port: number
  output: () => string
}

interface Fixtures {
  /** A folder of its own for the test. */
  folder: string
  start: (options?: StartOptions) => Promise<Running>
}

export const test = base.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern
  folder: async ({}, use) => {
    const folder = mkdtempSync(path.join(tmpdir(), 'web-e2e-'))
    await use(folder)
    rmSync(folder, { recursive: true, force: true })
  },

  start: async ({ folder }, use) => {
    const stops: (() => Promise<unknown>)[] = []
    await use(async ({ script = path.join(web, 'server/main.ts'), args = [], preview = false } = {}) => {
      const port = await freePort()
      const { APP_DATA_DIR, PREVIEW, ...env } = process.env
      void [APP_DATA_DIR, PREVIEW]
      const home = path.join(folder, 'home')
      mkdirSync(home, { recursive: true })
      const previewEnv = {
        PATH: env.PATH, HOME: home, TMPDIR: folder, PREVIEW: '1', PREVIEW_CODE: CODE, PORT: String(port),
        // A preview fetches by itself, but never from the real sources in a test.
        NODE_OPTIONS: `--import=${noSources}`,
      }
      const child = spawn(
        process.execPath,
        [script, ...(preview ? [] : ['--port', String(port), '--data-dir', path.join(folder, 'data')]), ...args],
        {
          env: preview ? previewEnv : env,
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      )
      const ended = new Promise((resolve) => child.once('exit', resolve))
      stops.push(async () => {
        child.kill()
        await ended
      })
      let output = ''
      // The address it is bound to: this computer only, though no test asks for that.
      const started = new RegExp(` is running at http://127\\.0\\.0\\.1:${port}\\n.*\\n`)
      const running = new Promise<void>((resolve, reject) => {
        for (const stream of [child.stdout, child.stderr]) {
          stream.on('data', (chunk: Buffer) => {
            output += chunk.toString()
            if (started.test(output)) resolve()
            else if (/ is running at .*\n.*\n/.test(output)) reject(new Error(`Not on 127.0.0.1 only:\n${output}`))
          })
        }
        void ended.then(() => reject(new Error(`The app ended:\n${output}`)))
      })
      await running
      return { origin: `http://127.0.0.1:${port}`, port, output: () => output }
    })
    await Promise.all(stops.map((stop) => stop()))
  },
})

export { expect }

/** Nothing sticks out at the side, and everything to tap is large enough for a finger. */
export async function expectGoodLayout(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  const small = await page.locator('button, input, nav a, header a').evaluateAll((elements) =>
    elements.filter((element) => element.getBoundingClientRect().height < 44).map((element) => element.outerHTML),
  )
  expect(small).toEqual([])
}

/** Everything the browser complains about, such as a script that the security policy stops. */
export function complaints(page: Page): string[] {
  const found: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') found.push(message.text())
  })
  page.on('pageerror', (error) => found.push(error.message))
  return found
}
