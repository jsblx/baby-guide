// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { defaultDataDir, readOptions, start } from '../../../server/start.ts'
import { isIgnored } from '../ignored.ts'
import { freePort, makeBuild, raw } from '../real-server.ts'
import { tempFolder } from '../temp-folder.ts'
import { overHttp, showAt } from './support.tsx'

const web = path.resolve(import.meta.dirname, '../../..')

beforeEach(() => {
  const log = vi.spyOn(console, 'log').mockReturnValue()
  onTestFinished(() => log.mockRestore())
})

/** The app as it is started for real, only with a build, a port and a folder of the test's own. */
async function started(env: NodeJS.ProcessEnv = {}) {
  const args = ['--port', String(await freePort()), '--data-dir', path.join(tempFolder(), 'data')]
  const server = await start(args, env, { buildDir: makeBuild() })
  onTestFinished(() => void server.close())
  return server.address() as AddressInfo
}

describe('DefaultsTest', () => {
  test('test_listens_on_this_computer_only_by_default', async () => {
    expect(readOptions([], {}).host).toBe('127.0.0.1')
    // What it is really bound to: an answer on 127.0.0.1 would also come from 0.0.0.0.
    expect((await started()).address).toBe('127.0.0.1')
    expect((await started({ HOST: '0.0.0.0', PREVIEW: '0' })).address).toBe('127.0.0.1')
  })

  test('test_data_folder_is_ignored_by_git', () => {
    expect(defaultDataDir).toBe(path.join(web, 'data'))
    expect(readFileSync(path.join(web, '.gitignore'), 'utf8').split('\n')).toContain('/data/')
    // The folder of the Python app may still be there, with the family's entries.
    expect(readFileSync(path.join(web, '../.gitignore'), 'utf8').split('\n')).toContain('/data/')
    for (const file of ['data/app.db', 'web/data/app.db', 'web/data/content/official.json', 'preview-data/app.db', 'x/any.db', 'x/any.sqlite3']) {
      expect(isIgnored(file), file).toBe(true)
    }
  })
})

describe('ServerTest', () => {
  let port: number
  beforeEach(async () => {
    port = (await started()).port
  })

  const save = async (headers: Record<string, string>) => {
    const body = JSON.stringify({ name: 'Sam', birthDate: '', dueDate: '' })
    return (await raw(port, '/api/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json', ...headers }, body })).status
  }

  test('test_serves_pages_and_saves_over_http', async () => {
    const { status, headers, body } = await raw(port, '/now')
    expect(status).toBe(200)
    expect(headers['content-security-policy']).toContain("default-src 'self'")
    expect(body).toBeTruthy()
    const head = await raw(port, '/now', { method: 'HEAD' })
    expect([head.status, head.body]).toEqual([200, ''])
    expect(await save({ Origin: `http://127.0.0.1:${port}` })).toBe(200)
    expect((await showAt(overHttp(port), '/now')).text).toContain('Sam')
  })

  test('test_other_sites_are_refused', async () => {
    expect(await save({ Origin: 'http://evil.example' })).toBe(403)
    expect(await save({ Origin: 'null' })).toBe(403)
    expect((await raw(port, '/now', { headers: { Host: 'evil.example' } })).status).toBe(403)
    expect((await showAt(overHttp(port), '/now')).text).not.toContain('Sam')
  })

  test('test_too_large_a_body_is_refused', async () => {
    const headers = { 'Content-Length': String(10 ** 9) }
    expect((await raw(port, '/api/profile', { method: 'PUT', headers })).status).toBe(413)
  })
})
