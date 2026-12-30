// @vitest-environment jsdom
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import type { MemoriesAnswer } from '../../../app/screens/memories/memory.ts'
import { addExamples, EXAMPLE_NAME } from '../../../server/examples.ts'
import { readPreviewSettings } from '../../../server/preview-settings.ts'
import { loadProfile, saveProfile } from '../../../server/profile.ts'
import { defaultDataDir, openData, readOptions, start } from '../../../server/start.ts'
import { currentAge } from '../../../shared/ages.ts'
import type { ContentAnswer } from '../../../shared/content.ts'
import { addDays, today } from '../../../shared/dates.ts'
import type { Ticks } from '../../../shared/milestones.ts'
import type { ProfileAnswer } from '../../../shared/profile.ts'
import { freePort, makeBuild, raw } from '../real-server.ts'
import { openApp } from '../test-app.ts'
import { tempFolder } from '../temp-folder.ts'
import { fakeWeb, PREVIEW_PAGES, PREVIEW_SITES } from '../update-pages.ts'
import { openCase, overHttp, showAt } from './support.tsx'

// RunTest, which starts the real command, is in ../start-commands.test.tsx.

const web = path.resolve(import.meta.dirname, '../../..')
const TAILNET = 'my-mac.tail1234.ts.net'
/** Title and note, as in the Python app. */
const MEMORIES = [
  ['First smile', 'Made-up example: a big smile during the morning nappy change.'],
  ['First trip to the park', 'Made-up example: slept through nearly all of it.'],
  ['A proud moment', 'Made-up example: a memory linked to a milestone.'],
  ['First giggle', 'Made-up example: the dog sneezed, and that was very funny.'],
] as const

/** The app as it is started for real, only with a build and stand-ins for the sources. */
async function started(args: string[], env: NodeJS.ProcessEnv) {
  const log = vi.spyOn(console, 'log').mockReturnValue()
  onTestFinished(() => log.mockRestore())
  const { fetcher, asked } = fakeWeb(PREVIEW_PAGES)
  const server = await start(args, env, { buildDir: makeBuild(), sources: { sites: PREVIEW_SITES, fetcher, say: () => undefined } })
  onTestFinished(() => void server.close())
  return { ...(server.address() as AddressInfo), asked, said: () => log.mock.calls.flat().join('\n') }
}

describe('ExamplesTest', () => {
  const add = ({ context, screens }: Awaited<ReturnType<typeof openApp>>) => addExamples(context, screens)

  test('test_every_screen_has_made_up_data', async () => {
    // The app ships no milestones to tick, so the made-up ones of the tests are used.
    const app = await openCase()
    await app.use('samples')
    add(app.now())
    const now = (await app.page('/now')).text
    expect(now).toContain(EXAMPLE_NAME)
    expect(now).toContain('6 months, ')
    const memories = (await app.page('/memories')).text
    for (const [title, note] of MEMORIES) {
      expect(memories).toContain(title)
      expect(memories).toContain(note)
      expect(note).toContain('Made-up example')
    }
    expect(memories).not.toContain('Before birth')
    expect((await app.page('/milestones')).text).toContain('2 done')
  })

  test('test_with_nothing_fetched_the_preview_says_so_and_ticks_nothing', async () => {
    const app = await openCase()
    add(app.now())
    const { text } = await app.page('/milestones')
    expect(text).toContain('Nothing has been fetched from a health source yet')
    expect(text).not.toContain('Sample')
    expect(text).not.toContain(' done')
  })

  test('test_the_age_is_right_on_any_day', async () => {
    for (const day of ['2027-01-01', '2027-07-31', '2028-02-29', '2026-12-28']) {
      const { context, screens } = await openApp()
      addExamples({ ...context, today: () => day }, screens)
      const birth = loadProfile(context.db).birthDate!
      expect(currentAge(birth, null, day)!.months, day).toBe(6)
      const first = context.db.prepare('SELECT min(happened_on) AS day FROM memories_entry').get()!.day as string
      expect(birth < first, day).toBe(true)
    }
  })

  test('test_a_restart_keeps_what_was_changed', async () => {
    const app = await openCase()
    add(app.now())
    const before = (await app.page('/memories')).html
    add(app.now())
    expect((await app.page('/memories')).html).toBe(before)
    for (const name of ['Changed', '']) { // "": every field of the profile cleared
      await app.settings({ name })
      add(app.now())
      const { text } = await app.page('/now')
      expect(text).toContain(name || 'Your baby')
      expect(text).not.toContain(EXAMPLE_NAME)
    }
  })
})

// Every start of the preview, also over what an earlier one kept.
describe('StartTest', () => {
  test('test_every_start_has_a_made_up_baby_of_six_months', async () => {
    const home = tempFolder()
    // Kept from an earlier preview: a baby of three weeks and a memory of then.
    const older = await openData(path.join(home, 'preview-data'), today)
    saveProfile(older.context.db, { name: EXAMPLE_NAME, birthDate: addDays(today(), -21), dueDate: null })
    older.context.db.prepare("INSERT INTO memories_entry (title, happened_on, note) VALUES ('Old', ?, '')").run(today())
    older.context.db.close()
    await started([], { PREVIEW: '1', PORT: String(await freePort()), HOME: home })
    const { context } = await openData(path.join(home, 'preview-data'), today)
    onTestFinished(() => context.db.close())
    const birth = loadProfile(context.db).birthDate!
    const memories = context.db.prepare('SELECT title, happened_on FROM memories_entry').all() as { title: string; happened_on: string }[]
    expect(currentAge(birth, null, today())!.months).toBe(6)
    expect(new Set(memories.map(({ title }) => title))).toEqual(new Set(MEMORIES.map(([title]) => title)))
    for (const { happened_on: day } of memories) expect(birth < day && day <= today(), day).toBe(true)
  })
})

// The preview has no sign-in: the tests of the Python app's code form have gone with it.
describe('GateTest', () => {
  let port: number
  beforeEach(async () => {
    ;({ port } = await started([], { PREVIEW: '1', PORT: String(await freePort()), HOME: tempFolder() }))
  })

  const ask = (method: string, address: string, headers: Record<string, string> = {}, body?: string) => raw(port, address, { method, headers, body })
  const saveName = (name: string, headers: Record<string, string> = {}) =>
    ask('PUT', '/api/profile', { 'Content-Type': 'application/json', ...headers }, JSON.stringify({ name, birthDate: '', dueDate: '' }))
  const text = async (address: string) => (await showAt(overHttp(port), address)).text

  test('test_the_app_opens_without_a_code', async () => {
    const page = await ask('GET', '/now')
    expect(page.status).toBe(200)
    expect(page.headers).not.toHaveProperty('set-cookie')
    expect(await text('/now')).toContain(EXAMPLE_NAME)
    expect(await text('/memories')).toContain(MEMORIES[0][0])
    expect((await ask('GET', '/assets/app.css')).status).toBe(200)
  })

  test('test_the_tailscale_address_works_and_other_names_do_not', async () => {
    for (const Host of [TAILNET, `${TAILNET}:8443`, '100.101.102.103:9000', '[fd7a:115c:a1e0::1]:9000', 'localhost']) {
      expect((await ask('GET', '/now', { Host })).status, Host).toBe(200)
    }
    for (const Host of ['evil.example', 'ts.net.evil.example', 'evilts.net', '100.1.2.3', '192.168.1.5', '']) {
      const { status, body } = await ask('GET', '/now', { Host })
      expect(status, Host).toBe(403)
      expect(body, Host).not.toContain('<')
    }
  })

  test('test_posts_from_other_sites_are_refused', async () => {
    for (const Origin of ['https://evil.example', 'null', 'https://other.tail1234.ts.net']) {
      expect((await saveName('Changed', { Host: TAILNET, Origin })).status, Origin).toBe(403)
    }
    expect(await text('/now')).not.toContain('Changed')
    expect((await saveName('Changed', { Host: TAILNET, Origin: `https://${TAILNET}` })).status).toBe(200)
    expect(await text('/now')).toContain('Changed')
  })
})

describe('SettingsTest', () => {
  const GOOD = { PREVIEW: '1', PORT: '8123', HOME: '/some/home' }

  test('test_reads_the_environment', () => {
    const { port, dataDir } = readPreviewSettings(GOOD)
    expect([port, dataDir]).toEqual([8123, '/some/home/preview-data'])
  })

  test('test_refuses_to_start_without_what_it_needs', async () => {
    const wanted: Record<string, (string | undefined)[]> = {
      PORT: [undefined, '', '0', 'x', '70000'],
      HOME: [undefined, '', 'relative'],
    }
    for (const [name, values] of Object.entries(wanted)) {
      for (const [index, value] of values.entries()) {
        const HOME = tempFolder()
        const env = { ...GOOD, HOME, [name]: value }
        await expect(start([], env, { buildDir: makeBuild() }), `${name}=${value}`).rejects.toThrow(name)
        // No data was opened.
        expect(existsSync(path.join(HOME, 'preview-data')), `${name}=${value}`).toBe(false)
        if (index) continue
        const { status, stderr } = spawnSync(process.execPath, ['server/main.ts'], {
          cwd: web, encoding: 'utf8', env: { ...env, PATH: process.env.PATH },
        })
        expect([status, stderr], name).toEqual([1, expect.stringContaining(name)])
      }
    }
  })

  test('test_without_preview_nothing_changes', async () => {
    for (const extra of [{}, { PREVIEW: '' }, { PREVIEW: '0' }]) {
      const env = { PORT: '8123', ...extra }
      expect(readOptions([], env)).toEqual({ host: '127.0.0.1', port: 8020, dataDir: defaultDataDir, preview: false, apiOnly: false })
      const args = ['--port', String(await freePort()), '--data-dir', path.join(tempFolder(), 'data')]
      const { address, port, asked } = await started(args, env)
      expect([address, String(port)]).toEqual(['127.0.0.1', args[1]])
      const get = async <T,>(what: string) => {
        const { status, body } = await raw(port, `/api/${what}`)
        expect(status, 'there is no sign-in').toBe(200)
        return JSON.parse(body) as T
      }
      // Nothing made up is added, and nothing is fetched.
      expect(await get<ProfileAnswer>('profile')).toEqual({ name: '', birthDate: null, dueDate: null, age: null })
      expect((await get<MemoriesAnswer>('memories')).entries).toEqual([])
      expect(await get<Ticks>('milestones/ticks')).toEqual({ listed: [], gone: [] })
      expect(await get<ContentAnswer>('content')).not.toHaveProperty('fetching')
      expect(asked).toEqual([])
    }
  })
})
