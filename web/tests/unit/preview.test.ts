import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { addExamples, EXAMPLE_NAME } from '../../server/examples.ts'
import { isPreview, readPreviewSettings } from '../../server/preview-settings.ts'
import { loadProfile } from '../../server/profile.ts'
import { start } from '../../server/start.ts'
import { currentAge } from '../../shared/ages.ts'
import type { ProfileAnswer } from '../../shared/profile.ts'
import viteConfig from '../../vite.config.ts'
import { openApp } from './test-app.ts'
import { tempFolder } from './temp-folder.ts'

const TAILNET = 'my-mac.tail1234.ts.net'

afterEach(() => vi.unstubAllEnvs())

async function openPreview() {
  const clientDir = tempFolder()
  mkdirSync(path.join(clientDir, 'assets'))
  writeFileSync(path.join(clientDir, 'index.html'), '<title>the app</title><script>inline()</script>')
  writeFileSync(path.join(clientDir, 'assets/app.js'), 'the script')
  const opened = await openApp(undefined, { clientDir, isPreview: true })
  addExamples(opened.context, opened.screens)
  return opened
}

test('the preview opens straight into the app, with no sign-in', async () => {
  const { ask } = await openPreview()
  const page = await ask('GET', '/now')
  expect(page.status).toBe(200)
  expect(await page.text()).toContain('the app')
  expect(page.headers.get('Set-Cookie')).toBeNull()
  // Exactly the scripts of the build may run inline.
  expect(page.headers.get('Content-Security-Policy')).toMatch(/script-src 'self' 'sha256-[\w+/=]+';/)
  expect(await (await ask('GET', '/assets/app.js')).text()).toBe('the script')
  expect((await ask('GET', '/assets/gone.js')).status).toBe(404)
  const profile = await ask('GET', '/api/profile')
  expect(((await profile.json()) as ProfileAnswer).name).toBe(EXAMPLE_NAME)
  // Nothing answers a posted code any more.
  expect((await ask('POST', '/', {}, 'code=x')).status).toBe(404)
})

test('the private Tailscale address works and other names do not', async () => {
  const { ask } = await openPreview()
  for (const Host of [TAILNET, `${TAILNET}:8443`, '100.64.0.1', '100.127.255.254:9000', '[fd7a:115c:a1e0::1]:9000', 'localhost']) {
    expect((await ask('GET', '/now', { Host })).status, Host).toBe(200)
  }
  for (const Host of [
    'evil.example', 'ts.net.evil.example', 'evilts.net', 'ts.net', '100.1.2.3', '100.128.0.1', '192.168.1.5',
    '[fd7a:115c:a1e1::1]', `${TAILNET}@evil.example`, `evil.example/${TAILNET}`, '',
  ]) {
    const answer = await ask('GET', '/now', { Host })
    expect(answer.status, Host).toBe(403)
    expect(await answer.text()).not.toContain('<')
  }
})

test('requests from other sites are refused', async () => {
  const { saveProfile, ask } = await openPreview()
  const sent = { name: 'Changed', birthDate: '', dueDate: '' }
  for (const Origin of ['https://evil.example', 'null', 'https://other.tail1234.ts.net']) {
    expect((await saveProfile(sent, { Host: TAILNET, Origin })).status, Origin).toBe(403)
  }
  expect(await (await ask('GET', '/api/profile')).text()).not.toContain('Changed')
  expect((await saveProfile(sent, { Host: TAILNET, Origin: `https://${TAILNET}` })).status).toBe(200)
})

// carried-over/preview: test_the_age_is_right_on_any_day, test_every_screen_has_made_up_data
test.each(['2027-01-01', '2027-07-31', '2028-02-29', '2026-12-28'])('the made-up baby is about six months old on %s', async (day) => {
  const { context, screens } = await openApp()
  addExamples({ ...context, today: () => day }, screens)
  const { birthDate } = loadProfile(context.db)
  expect(currentAge(birthDate, null, day)?.months).toBe(6)
  const days = context.db.prepare('SELECT happened_on FROM memories_entry').all().map((row) => row.happened_on as string)
  expect(days).toHaveLength(4)
  // None before the birth or still to come.
  for (const happened of days) expect(birthDate! < happened && happened <= day, happened).toBe(true)
})

describe('settings', () => {
  const GOOD = { PREVIEW: '1', PORT: '8123', HOME: '/some/home' }

  test('come from the environment', () => {
    expect(readPreviewSettings(GOOD)).toEqual({ port: 8123, dataDir: '/some/home/preview-data' })
    expect([undefined, '', '0'].map((PREVIEW) => isPreview({ PREVIEW }))).toEqual([false, false, false])
  })

  test.each([
    ['PORT', [undefined, '', '0', 'x', '70000']],
    ['HOME', [undefined, '', 'relative']],
  ])('it does not start without %s', async (name, values) => {
    for (const value of values) {
      await expect(start([], { ...GOOD, [name]: value })).rejects.toThrow(name)
    }
  })
})

test('Vite never serves a preview', () => {
  const config = viteConfig as (env: { command: string; mode: string }) => unknown
  vi.stubEnv('PREVIEW', '1')
  expect(() => config({ command: 'serve', mode: 'development' })).toThrow('never served by Vite')
})
