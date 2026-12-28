import type * as ChildProcess from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, onTestFinished, test, vi } from 'vitest'
import { defaultDataDir, readOptions } from '../../server/start.ts'
import type * as StartModule from '../../server/start.ts'
import type { Content } from '../../shared/content.ts'
import { project, useFreePorts } from './project.ts'
import { freePort, raw } from './real-server.ts'
import { tempFolder } from './temp-folder.ts'

// Every command finds the data folder by one rule: --data-dir wins over APP_DATA_DIR, without both it
// is web/data, and a relative folder counts from the folder in which the command is typed.

const web = path.resolve(import.meta.dirname, '../..')
const { packageManager } = JSON.parse(readFileSync(path.join(web, 'package.json'), 'utf8')) as { packageManager: string }

type Command = 'start' | 'dev' | 'update'

/** The folder that a command would open when it is typed in `typedIn`. Nothing is started, and no folder is opened. */
async function folderOf(command: Command, args: string[], env: Record<string, string>, typedIn: string): Promise<string> {
  const [cwd, argv] = [process.cwd(), process.argv]
  onTestFinished(() => {
    process.chdir(cwd)
    process.argv = argv
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    for (const file of ['node:child_process', '../../server/start.ts', '../../update/run.ts']) vi.doUnmock(file)
    vi.resetModules()
  })
  vi.resetModules()
  for (const name of ['PREVIEW', 'APP_DATA_DIR']) vi.stubEnv(name, env[name])
  vi.spyOn(process, 'on').mockReturnThis()
  vi.spyOn(process, 'once').mockReturnThis()
  vi.spyOn(process, 'exit').mockReturnValue(undefined as never)
  vi.spyOn(console, 'log').mockReturnValue()

  const spawn = vi.fn((what: string, given: string[], options: ChildProcess.SpawnOptions) => {
    void [what, given, options]
    return { on: () => undefined, kill: () => true }
  })
  // Installing and building does nothing; the pnpm that is asked for is there.
  const execFileSync = () => packageManager.replace('pnpm@', '')
  const start = vi.fn((given: string[]) => Promise.resolve(void given))
  const update = vi.fn((folder: string) => Promise.resolve(!!folder))
  vi.doMock('node:child_process', () => ({ spawn, execFileSync }))
  vi.doMock('../../server/start.ts', async (actual) => ({ ...(await actual<typeof StartModule>()), start }))
  vi.doMock('../../update/run.ts', () => ({ update }))

  process.argv = ['node', `${command}.ts`, ...args]
  process.chdir(typedIn)
  await import(`../../scripts/${command}.ts`)
  if (command === 'update') return update.mock.calls[0]![0]

  let given = start.mock.calls[0]?.[0]
  if (command === 'dev') {
    const [, childArgs, options] = spawn.mock.calls.find(([, childArgs]) => childArgs.includes('server/main.ts'))!
    given = childArgs.slice(childArgs.indexOf('server/main.ts') + 1)
    // The server is started in another folder, and is not told another data folder in the environment.
    process.chdir(options.cwd as string)
    expect(options.env).not.toHaveProperty('APP_DATA_DIR')
  }
  // The server gets one folder, as a full path, in place of what was typed.
  expect(given!.filter((arg) => arg.startsWith('--data-dir'))).toEqual(['--data-dir'])
  const folder = given![given!.indexOf('--data-dir') + 1]!
  expect(readOptions(given!, process.env).dataDir).toBe(folder)
  return folder
}

const COMMANDS: Command[] = ['start', 'dev', 'update']

test.each<[string, string[], Record<string, string>, (typedIn: string) => string]>([
  ['--data-dir x', ['--data-dir', 'x'], {}, (typedIn) => path.join(typedIn, 'x')],
  ['--data-dir=x', ['--data-dir=x'], {}, (typedIn) => path.join(typedIn, 'x')],
  ['a folder above', ['--data-dir', '../x'], {}, (typedIn) => path.join(path.dirname(typedIn), 'x')],
  ['a full path', ['--data-dir', '/given/x'], {}, () => '/given/x'],
  ['APP_DATA_DIR', [], { APP_DATA_DIR: 'y' }, (typedIn) => path.join(typedIn, 'y')],
  ['both', ['--data-dir', 'x'], { APP_DATA_DIR: 'y' }, (typedIn) => path.join(typedIn, 'x')],
  ['neither', [], {}, () => path.join(web, 'data')],
  ['both empty', ['--data-dir', ''], { APP_DATA_DIR: '' }, () => path.join(web, 'data')],
])('start, dev and update find the same data folder: %s', async (_, args, env, expected) => {
  const typedIn = realpathSync(tempFolder())
  const found: Partial<Record<Command, string>> = {}
  for (const command of COMMANDS) found[command] = await folderOf(command, args, env, typedIn)
  const folder = expected(typedIn)
  expect(found).toEqual({ start: folder, dev: folder, update: folder })
  expect(defaultDataDir).toBe(path.join(web, 'data'))
})

/** A copy of the project, and another folder to type its commands in. */
function elsewhere() {
  const { copy, top, run } = project()
  const typedIn = path.join(top, 'elsewhere')
  mkdirSync(typedIn)
  return {
    copy,
    typedIn,
    type: (script: string, args: string, env?: Record<string, string>) =>
      run(`node "${path.join(copy, 'scripts', script)}" ${args}`, env, typedIn),
    expectIn: (file: string) => {
      expect(existsSync(path.join(typedIn, file)), file).toBe(true)
      for (const wrong of ['family', 'data']) expect(existsSync(path.join(copy, wrong)), `web/${wrong}`).toBe(false)
    },
  }
}

const isAnswering = async (port: number) => {
  const answer = await raw(port, '/api/profile').catch(() => undefined)
  return answer?.status === 200 ? true : undefined
}

test('a normal start keeps its data where it was told to in the folder it was typed in', { timeout: 60_000 }, async () => {
  const { type, expectIn } = elsewhere()
  const port = await freePort()
  const { until } = type('start.ts', `--port ${port} --data-dir family`)
  await until('the server answered', () => isAnswering(port))
  expectIn('family/app.db')
})

test.each<[string, string, Record<string, string>]>([
  ['--data-dir', '--data-dir family', {}],
  ['APP_DATA_DIR', '', { APP_DATA_DIR: 'family' }],
])('the development start keeps its data there too: %s', { timeout: 60_000 }, async (_, args, env) => {
  const { copy, type, expectIn } = elsewhere()
  const { apiPort } = await useFreePorts(copy)
  const { until } = type('dev.ts', args, env)
  await until('the server answered', () => isAnswering(apiPort))
  expectIn('family/app.db')
})

test('fetching saves its content there too', { timeout: 60_000 }, async () => {
  const { copy, typedIn, type, expectIn } = elsewhere()
  const go = path.join(typedIn, 'go')
  writeFileSync(go, '')
  const standIn = pathToFileURL(path.join(copy, 'tests/unit/stand-in-sources.ts')).href
  const { until, output } = type('update.ts', '--data-dir family', { NODE_OPTIONS: `--import=${standIn}`, STAND_IN_GO: go })
  await until('all was saved', () => /^Restart the app/m.exec(output())?.[0])
  expectIn('family/content/official.json')
  const { milestones } = JSON.parse(readFileSync(path.join(typedIn, 'family/content/official.json'), 'utf8')) as Content
  expect(milestones.map(({ title }) => title)).toContain('Wave 6 months Wiggl')
})

test('a wrong option ends every command with a message, before it starts anything', { timeout: 60_000 }, async () => {
  const { typedIn, type } = elsewhere()
  for (const script of ['start.ts', 'dev.ts', 'update.ts']) {
    const { ended, output } = type(script, '--data family')
    expect(await ended, script).toBe(1)
    expect(output(), script).toContain("Unknown option '--data'")
    expect(existsSync(path.join(typedIn, 'family'))).toBe(false)
  }
})

test('--help tells of the option and ends', { timeout: 60_000 }, async () => {
  const { type } = elsewhere()
  for (const script of ['start.ts', 'dev.ts', 'update.ts']) {
    const { ended, output } = type(script, '--help')
    expect(await ended, script).toBe(0)
    expect(output(), script).toContain('--data-dir FOLDER')
  }
})
