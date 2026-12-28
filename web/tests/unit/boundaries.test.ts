import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { createServer, type AddressInfo } from 'node:net'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { EXAMPLE_NAME } from '../../server/examples.ts'
import { saveProfile } from '../../server/profile.ts'
import { DEFAULT_PORT, defaultDataDir, openData, readOptions, start } from '../../server/start.ts'
import type { ContentAnswer } from '../../shared/content.ts'
import { addDays, today } from '../../shared/dates.ts'
import type { ProfileAnswer } from '../../shared/profile.ts'
import viteConfig from '../../vite.config.ts'
import { openApp } from './test-app.ts'
import { tempFolder } from './temp-folder.ts'
import { fakeWeb, PREVIEW_PAGES, PREVIEW_SITES } from './update-pages.ts'

// What the app must never do: hand out other files, open itself to the network, or touch real data in
// a preview. Each test names the one of the Python app (tests/) that held the same.

const repository = path.resolve(import.meta.dirname, '../../..')
const SECRET = 'the secret text'
const CODE = 'test-code-42'

beforeEach(() => void vi.spyOn(console, 'log').mockReturnValue())
afterEach(() => {
  vi.restoreAllMocks()
  vi.doUnmock('node:child_process')
})

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1')
  await new Promise((resolve) => probe.once('listening', resolve))
  const { port } = probe.address() as AddressInfo
  await new Promise((resolve) => probe.close(resolve))
  return port
}

/** A build of its own, with a file beside it that nobody may read. */
function makeBuild() {
  const build = tempFolder()
  const buildDir = path.join(build, 'client')
  mkdirSync(path.join(buildDir, 'assets'), { recursive: true })
  writeFileSync(path.join(buildDir, 'index.html'), '<title>the page</title>')
  writeFileSync(path.join(buildDir, 'assets/app.js'), 'the script')
  writeFileSync(path.join(build, 'secret.txt'), SECRET)
  return buildDir
}

/** The address goes out exactly as written; fetch() and URL would tidy it up first. */
const raw = (port: number, address: string, { method = 'GET', headers = {}, body = '' } = {}) =>
  new Promise<{ status: number; body: string; cookie: string }>((resolve, reject) => {
    const sent = request({ host: '127.0.0.1', port, path: address, method, headers, agent: false }, (answer) => {
      let text = ''
      answer.on('data', (chunk: Buffer) => (text += chunk.toString()))
      answer.on('end', () =>
        resolve({ status: answer.statusCode!, body: text, cookie: answer.headers['set-cookie']?.[0]?.split(';')[0] ?? '' }),
      )
    })
    sent.on('error', reject).end(body)
  })

/** The app as it is started for real, only with a build and sources of the test's own. */
async function started(env: NodeJS.ProcessEnv = {}, args: string[] = []) {
  const web = fakeWeb(PREVIEW_PAGES)
  const server = await start(args, env, {
    buildDir: makeBuild(),
    sources: { sites: PREVIEW_SITES, fetcher: web.fetcher, say: () => undefined },
  })
  onTestFinished(() => void server.close())
  const { address, port } = server.address() as AddressInfo
  return { address, port, asked: web.asked }
}

const normal = async (env: NodeJS.ProcessEnv = {}) =>
  started(env, ['--port', String(await freePort()), '--data-dir', path.join(tempFolder(), 'data')])

// tests/test_shell.py: test_static_files_stay_inside_their_folder
test('static files stay inside their folder', async () => {
  // Without the sign-in code of a preview, behind which every address is refused.
  const { port } = await normal()
  const asset = { status: 200, body: 'the script' }
  expect(await raw(port, '/assets/app.js')).toMatchObject(asset)

  const ups = ['../', '..%2F', '..%2f', '%2E%2E/', '%2e%2e%2f', '%2E%2E%2F', '..%5C', '..%5c', '..\\', '%2e%2e%5c', '%252e%252e%252f']
  const addresses = ['/', '/assets/'].flatMap((folder) => [
    ...ups.flatMap((up) => [1, 2, 3].map((times) => `${folder}${up.repeat(times)}secret.txt`)),
    ...['../', '..%2F'].flatMap((up) => ['%00', '%00.js'].map((end) => `${folder}${up.repeat(2)}secret.txt${end}`)),
    `${folder}%00/../../secret.txt`,
    `${folder}%00..%2F..%2Fsecret.txt`,
    `${folder}app.js%00`,
  ])
  for (const address of addresses) {
    const { status, body } = await raw(port, address)
    expect(body, address).not.toContain(SECRET)
    expect([400, 404], address).toContain(status)
  }
  // The route was working all the while.
  expect(await raw(port, '/assets/app.js')).toMatchObject(asset)
})

// tests/test_server.py: test_serves_pages_and_saves_over_http; tests/test_shell.py: test_unknown_pages_and_methods
test('pages come over http, and only to be read', async () => {
  const { port } = await normal()
  expect(await raw(port, '/now')).toMatchObject({ status: 200, body: '<title>the page</title>' })
  expect(await raw(port, '/now', { method: 'HEAD' })).toMatchObject({ status: 200, body: '' })
  expect((await raw(port, '/now', { method: 'POST' })).status).toBe(404)
  expect((await raw(port, '/assets/gone.js')).status).toBe(404)
})

describe('a normal start', () => {
  // tests/test_server.py: test_listens_on_this_computer_only_by_default
  // tests/test_preview.py: test_without_preview_nothing_changes
  test.each([{}, { PREVIEW: '' }, { PREVIEW: '0' }])(
    'listens on this computer only, asks for no code, fetches nothing and adds no made-up data: %j',
    async (extra) => {
      const { address, port, asked } = await normal({ PORT: '8123', PREVIEW_CODE: CODE, ...extra })
      expect(address).toBe('127.0.0.1')
      const profile = await raw(port, '/api/profile')
      expect([profile.status, JSON.parse(profile.body)]).toEqual([200, { name: '', birthDate: null, dueDate: null, age: null }])
      expect(JSON.parse((await raw(port, '/api/memories')).body)).toMatchObject({ entries: [] })
      const content = JSON.parse((await raw(port, '/api/content')).body) as ContentAnswer
      expect([content.milestones, content.activities, content.fetching]).toEqual([[], [], undefined])
      expect(asked).toEqual([])
    },
  )

  test('uses its own port and data folder, also with what a preview needs in the environment', () => {
    const env = { PORT: '8123', PREVIEW_CODE: CODE, HOME: '/some/home', HOST: '0.0.0.0' }
    expect(readOptions([], env)).toEqual({
      host: '127.0.0.1', port: DEFAULT_PORT, dataDir: defaultDataDir, code: null, apiOnly: false,
    })
  })

  // The --host option of app/server.py: only who asks for it is on the network, and with a warning.
  test('opens to the network only when it is told to', async () => {
    expect(readOptions(['--host', '0.0.0.0'], {}).host).toBe('0.0.0.0')
    // Node takes an empty address for every address.
    for (const none of ['', ' ']) expect(() => readOptions(['--host', none], {})).toThrow('--host must be an address')
    const named = { Host: 'my-mac.local:8020' }
    expect((await (await openApp()).ask('GET', '/api/profile', named)).status).toBe(403)
    const { ask, saveProfile: save } = await openApp(undefined, { anyHost: true })
    expect((await ask('GET', '/api/profile', named)).status).toBe(200)
    expect((await save({ name: 'X', birthDate: '', dueDate: '' }, { ...named, Origin: 'http://evil.example' })).status).toBe(403)
  })

  // tests/test_app_name.py: test_command_line_help_uses_the_name (tests/unit/app-name.test.tsx has the name)
  test('says which options there are', () => {
    const { status, stdout } = spawnSync(process.execPath, ['server/main.ts', '--help'], {
      cwd: path.join(repository, 'web'), encoding: 'utf8', env: { PATH: process.env.PATH },
    })
    expect(status).toBe(0)
    for (const option of ['--host', '--port', '--data-dir']) expect(stdout).toContain(option)
  })
})

// Like test_listens_on_this_computer_only_by_default, for "pnpm dev", which starts two servers.
test('the dev command listens on this computer only', async () => {
  const spawn = vi.fn((command: string, args: string[]) => {
    void [command, args]
    return { on: () => undefined, kill: () => true }
  })
  vi.doMock('node:child_process', () => ({ spawn }))
  vi.spyOn(process, 'on').mockReturnThis()
  vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'dev.ts'])
  vi.stubEnv('PREVIEW', '')
  await import('../../scripts/dev.ts')
  vi.unstubAllEnvs()

  const [[, server], [vite, viteArgs]] = spawn.mock.calls as [[string, string[]], [string, string[]]]
  expect(server.slice(0, 2)).toEqual(['--watch', 'server/main.ts'])
  expect(readOptions(server.slice(2), {})).toMatchObject({ host: '127.0.0.1', apiOnly: true })
  // Vite has no address on its command line, so the one of its settings counts.
  expect([path.basename(vite), viteArgs]).toEqual(['react-router', ['dev']])
  const settings = (viteConfig as (env: object) => { server: { host: string } })({ command: 'serve', mode: 'development' })
  expect(settings.server.host).toBe('127.0.0.1')
})

// tests/test_preview.py: test_every_start_has_a_made_up_baby_of_six_months and
// test_starts_on_this_computer_only_with_example_data
test('a preview starts anew in its own folder, on this computer only, and fetches the sources', async () => {
  const home = tempFolder()
  const real = path.join(home, 'real')
  // Kept from an earlier preview: a baby of three weeks and a memory of then.
  const older = await openData(path.join(home, 'preview-data'), today)
  saveProfile(older.context.db, { name: EXAMPLE_NAME, birthDate: addDays(today(), -21), dueDate: null })
  older.context.db.exec("INSERT INTO memories_entry (title, happened_on, note) VALUES ('Old', '2026-12-01', '')")
  older.context.db.close()

  const env = { PREVIEW: '1', PREVIEW_CODE: CODE, PORT: String(await freePort()), HOME: home, APP_DATA_DIR: real }
  const { address, port } = await started(env, ['--host', '0.0.0.0', '--data-dir', real])
  expect([address, String(port)]).toEqual(['127.0.0.1', env.PORT])
  expect(existsSync(real)).toBe(false)

  expect((await raw(port, '/api/content')).status).toBe(401)
  const { cookie } = await raw(port, '/', { method: 'POST', body: `code=${CODE}` })
  const get = async <T>(what: string) => JSON.parse((await raw(port, `/api/${what}`, { headers: { Cookie: cookie } })).body) as T
  const { age, birthDate } = await get<ProfileAnswer>('profile')
  expect(age?.months).toBe(6)
  const { entries } = await get<{ entries: { title: string; happenedOn: string }[] }>('memories')
  expect(entries.map(({ title }) => title)).toEqual(['First giggle', 'A proud moment', 'First trip to the park', 'First smile'])
  for (const { happenedOn } of entries) expect(birthDate! < happenedOn && happenedOn <= today()).toBe(true)

  await vi.waitFor(async () => {
    const { fetching, milestones, activities } = await get<ContentAnswer>('content')
    expect(fetching).toEqual({ text: '', running: false })
    expect(milestones.map(({ title }) => title)).toContain('Wave 6 months Wiggl')
    expect(activities.map(({ title }) => title)).toContain('Tummy games')
  })
})

// tests/test_generated_files.py, both tests
describe.skipIf(!existsSync(path.join(repository, '.git')))('what builds and test runs make', () => {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' })

  test('is not in the repository', () => {
    // .gitignore alone does not ensure that: it has no effect on a file that is already tracked.
    expect(git('ls-files', '--cached', '--ignored', '--exclude-per-directory=.gitignore')).toBe('')
  })

  test.each(['build', '.react-router', 'test-results', 'playwright-report', 'node_modules'])('is ignored: %s', (folder) => {
    const file = `web/${folder}/file`
    // The setting leaves out the list of whoever runs this. It throws if the file is not ignored.
    expect(git('-c', 'core.excludesFile=', 'check-ignore', '--no-index', file).trim()).toBe(file)
  })
})
