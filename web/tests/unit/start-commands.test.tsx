// @vitest-environment jsdom
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test } from 'vitest'
import { WEB_PORT } from '../../scripts/dev-ports.ts'
import { EXAMPLE_NAME } from '../../server/examples.ts'
import { APP_NAME } from '../../shared/config.ts'
import type { Content } from '../../shared/content.ts'
import type { ProfileAnswer } from '../../shared/profile.ts'
import { FORM, overHttp, showAt } from './carried-over/support.tsx'
import { filledIn, project, useFreePorts } from './project.ts'
import { freePort, raw } from './real-server.ts'
import { tempFolder } from './temp-folder.ts'

// The commands in README.md, run as they are written there: only their placeholders are filled in.
// Each runs in a copy of the project, with an empty home folder. Nothing is downloaded: a stand-in
// for pnpm installs nothing, and made-up pages stand in for the official sources.

const web = path.resolve(import.meta.dirname, '../..')
const README = readFileSync(path.join(web, '../README.md'), 'utf8')
const CODE = 'test-code-42'
const FETCHING = 'Fetching milestones and ideas from official health sources'

/** The commands under a heading of the README. */
function commandsUnder(heading: string): string[] {
  const section = README.split(/^## /m).find((part) => part.startsWith(`${heading}\n`))
  expect(section, heading).toBeDefined()
  return [...section!.matchAll(/^ {4}(\S.*)$/gm)].map(([, command]) => command!)
}

/** The preview as README.md starts it, with `more` after the command. */
async function startPreview(more = '', env: Record<string, string> = {}) {
  const { copy, top, home, run, pnpm } = project()
  const port = await freePort()
  const [command, ...others] = commandsUnder('Phone preview')
  expect(others).toEqual([])
  const go = path.join(top, 'go')
  const standIn = pathToFileURL(path.join(copy, 'tests/unit/stand-in-sources.ts')).href
  const filled = filledIn(command!, { '8030': String(port), '/full/path/of/an/empty/folder': home, 'a-code-you-choose': CODE })
  expect(readdirSync(home)).toEqual([])
  const { until, output } = run(filled + more, { NODE_OPTIONS: `--import=${standIn}`, STAND_IN_GO: go, ...env })
  // The address it says is the one it really listens on.
  const line = await until('it was running', () => /^.* is running at .*$/m.exec(output())?.[0])
  expect(line).toBe(`${APP_NAME} is running at http://127.0.0.1:${port}`)
  expect(pnpm()).toBe('install --frozen-lockfile --ignore-scripts\n')

  const first = await raw(port, '/')
  expect(first.status).toBe(401)
  expect(first.body).toContain('Sign-in code')
  const { status, cookie } = await raw(port, '/', { method: 'POST', headers: FORM, body: `code=${CODE}` })
  expect(status).toBe(303)
  const ask = overHttp(port, { Cookie: cookie })
  const get = async <T,>(address: string) => (await ask('GET', address)).json() as Promise<T>
  return { home, until, ask, get, output, letGo: () => writeFileSync(go, '') }
}

test('test_starts_on_this_computer_only_with_example_data (the preview command of README.md)', { timeout: 60_000 }, async () => {
  const real = path.join(tempFolder(), 'real')
  // Options must not open the preview to the network or to real data.
  const { home, ask } = await startPreview(` --host 0.0.0.0 --data-dir "${real}"`, { APP_DATA_DIR: real })
  expect((await showAt(ask, '/now')).text).toContain(EXAMPLE_NAME)
  // The first pages come while the sources are still being asked.
  for (const address of ['/now', '/milestones', '/ideas']) {
    expect((await ask('GET', address)).status, address).toBe(200)
    const page = await showAt(ask, address)
    expect(page.text, address).toContain(FETCHING)
    expect(page.text, address).not.toContain('scripts/update.ts')
    expect(page.asksAgain, address).toBe(true)
  }
  expect(existsSync(path.join(home, 'preview-data/app.db'))).toBe(true)
  expect(existsSync(real)).toBe(false)
})

test('the preview command of README.md shows a baby of six months and what it fetched', { timeout: 60_000 }, async () => {
  const { ask, get, until, output, letGo } = await startPreview()
  const { name, age } = await get<ProfileAnswer>('/api/profile')
  expect([name, age?.months]).toEqual([EXAMPLE_NAME, 6])
  expect((await get<Content>('/api/content')).milestones).toEqual([])

  letGo()
  await until('all was fetched', () => /^Saved .*$/m.exec(output())?.[0])
  const now = await showAt(ask, '/now')
  for (const text of [EXAMPLE_NAME, 'Wave 6 months Wiggl', 'Spoon in a tin']) expect(now.text).toContain(text)
  expect(now.text).not.toContain(FETCHING)
  expect((await showAt(ask, '/milestones')).text).toContain('Wave 8 months Chatt')
  expect((await showAt(ask, '/ideas?age=all')).text).toContain('Tummy games')
})

test('the development command of README.md answers on this computer only', { timeout: 60_000 }, async () => {
  const { copy, home, run } = project()
  const { webPort, apiPort } = await useFreePorts(copy)
  const listening = path.join(path.dirname(copy), 'listening.mjs')
  writeFileSync(
    listening,
    `import { Server } from 'node:net'
const { listen } = Server.prototype
Server.prototype.listen = function (...args) {
  this.once('listening', () => {
    const { address, port } = this.address() ?? {}
    if (port) console.log('LISTENING ' + address + ' ' + port)
  })
  return listen.apply(this, args)
}
`,
  )

  const commands = commandsUnder('Development')
  expect(commands).toHaveLength(3)
  // The one before installs what the lock file says, without running any script of a package.
  expect(commands[1]).toMatch(/ --dir web install --frozen-lockfile --ignore-scripts$/)
  expect(README).toContain(`Open http://127.0.0.1:${WEB_PORT}.`)
  expect(readdirSync(home)).toEqual([])
  const { until, output } = run(commands[2]!, { NODE_OPTIONS: `--import=${pathToFileURL(listening).href}` })
  const answer = (port: number, address: string) => raw(port, address).catch(() => undefined)
  const first = await until('the first screen came', async () => {
    const found = await answer(webPort, '/')
    return found?.status === 200 ? found : undefined
  })
  expect(first.body).toContain(`<title>${APP_NAME}</title>`)
  expect((await raw(webPort, '/now')).status).toBe(200)
  const profile = await until('the server answered', async () => {
    const found = await answer(webPort, '/api/profile')
    return found?.status === 200 ? found : undefined
  })
  expect(JSON.parse(profile.body)).toMatchObject({ name: '' })
  const addresses = new Set([...output().matchAll(/LISTENING (.*)$/gm)].map(([, address]) => address))
  expect(addresses).toEqual(new Set([`127.0.0.1 ${webPort}`, `127.0.0.1 ${apiPort}`]))
})
