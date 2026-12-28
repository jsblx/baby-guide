import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { defaultDataDir } from '../../server/start.ts'
import type { Content } from '../../shared/content.ts'
import { MAX_NAME, type ProfileAnswer } from '../../shared/profile.ts'
import { openApp } from './test-app.ts'
import { tempFolder } from './temp-folder.ts'

const EMPTY = { name: '', birthDate: null, dueDate: null }

test('the data folder is ignored by git', () => {
  const web = path.resolve(import.meta.dirname, '../..')
  expect(defaultDataDir).toBe(path.join(web, 'data'))
  expect(readFileSync(path.join(web, '.gitignore'), 'utf8').split('\n')).toContain('/data/')
})

describe('the profile', () => {
  test('is empty at first, and is kept with its age', async () => {
    const dataDir = path.join(tempFolder(), 'data')
    const first = await openApp(dataDir)
    expect(await first.get('/api/profile')).toEqual({ ...EMPTY, age: null })
    const sent = { name: ' Sam <3 ', birthDate: '2026-12-18', dueDate: '' }
    const saved = { name: 'Sam <3', birthDate: '2026-12-18', dueDate: null }
    const answer = await first.saveProfile(sent)
    expect(await answer.json()).toMatchObject({ ...saved, age: { text: '1 week, 3 days old' } })
    first.context.db.close()

    const second = await openApp(dataDir)
    expect(await second.get('/api/profile')).toMatchObject({ ...saved, age: { text: '1 week, 3 days old' } })
    await second.saveProfile(EMPTY)
    expect(await second.get('/api/profile')).toEqual({ ...EMPTY, age: null })
  })

  test('has an age before birth too', async () => {
    const { get, saveProfile } = await openApp()
    await saveProfile({ ...EMPTY, dueDate: '2027-01-11' })
    expect((await get<ProfileAnswer>('/api/profile')).age?.text).toBe('Due in 2 weeks')
  })

  test('refuses bad input and changes nothing', async () => {
    const { get, ask, saveProfile } = await openApp()
    await saveProfile({ ...EMPTY, name: 'Kept' })
    for (const [sent, message] of [
      [{ ...EMPTY, birthDate: '2026-12-29' }, 'cannot be in the future'],
      [{ ...EMPTY, birthDate: '2026-02-30' }, 'birth date as a real date'],
      [{ ...EMPTY, dueDate: '20260101' }, 'due date as a real date'],
      [{ ...EMPTY, name: 'x'.repeat(MAX_NAME + 1) }, `at most ${MAX_NAME}`],
      [{ name: 'Only a name' }, 'incomplete'],
      [{ ...EMPTY, name: 5 }, 'incomplete'],
      [[], 'incomplete'],
    ] as const) {
      const answer = await saveProfile(sent)
      expect(answer.status).toBe(400)
      expect(((await answer.json()) as { error: string }).error).toContain(message)
    }
    expect((await ask('PUT', '/api/profile', {}, 'not json')).status).toBe(400)
    expect((await get<ProfileAnswer>('/api/profile')).name).toBe('Kept')
  })
})

test('the content is served with the source of every item', async () => {
  const dataDir = path.join(tempFolder(), 'data')
  mkdirSync(path.join(dataDir, 'content'), { recursive: true })
  const sample = readFileSync(path.resolve(import.meta.dirname, '../samples/sample.json'))
  writeFileSync(path.join(dataDir, 'content/sample.json'), sample)
  const { get } = await openApp(dataDir)
  const content = await get<Content>('/api/content')
  expect(content.links.length).toBeGreaterThan(0)
  for (const { source } of [...content.milestones, ...content.activities]) {
    expect(source.name).toContain('Sample placeholder')
    expect(source.url).toMatch(/^https:/)
    expect(source.fetched).toBe('2025-03-14')
  }
})

describe('requests', () => {
  test('other sites are refused', async () => {
    const { ask, get, saveProfile } = await openApp()
    const sent = { ...EMPTY, name: 'Changed' }
    for (const Host of ['evil.example', 'my-mac.tail1234.ts.net', '100.101.102.103', '192.168.1.5:8020', 'x@localhost', '']) {
      expect((await ask('GET', '/api/profile', { Host })).status, Host).toBe(403)
    }
    const foreign: Record<string, string>[] = [
      { Origin: 'http://evil.example' },
      { Origin: 'null' },
      { Origin: 'http://localhost:3000' },
      { 'Sec-Fetch-Site': 'cross-site' },
      { 'Sec-Fetch-Site': 'same-site', 'Sec-Fetch-Mode': 'navigate' },
    ]
    for (const headers of foreign) {
      expect((await saveProfile(sent, headers)).status, JSON.stringify(headers)).toBe(403)
    }
    expect((await ask('GET', '/api/profile', { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'no-cors' })).status).toBe(403)
    expect((await get<ProfileAnswer>('/api/profile')).name).toBe('')
  })

  test('the own pages and links from elsewhere work', async () => {
    const { ask, saveProfile } = await openApp()
    const own = { Origin: 'http://localhost:8020', 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Mode': 'cors' }
    expect((await saveProfile(EMPTY, own)).status).toBe(200)
    const link = { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'navigate' }
    expect((await ask('GET', '/api/profile', link)).status).toBe(200)
    for (const Host of ['127.0.0.1:8020', '[::1]:8020', 'LOCALHOST']) {
      expect((await ask('GET', '/api/profile', { Host })).status, Host).toBe(200)
    }
  })

  test('unknown addresses, large bodies and the headers', async () => {
    const { ask } = await openApp()
    expect((await ask('GET', '/api/nothing')).status).toBe(404)
    expect((await ask('PUT', '/api/profile', { 'Content-Length': String(10 ** 9) }, '{}')).status).toBe(413)
    const { headers } = await ask('GET', '/api/profile')
    expect(headers.get('Content-Security-Policy')).toContain("default-src 'self'")
    expect(headers.get('Cache-Control')).toBe('no-store')
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff')
  })
})
