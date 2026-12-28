import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { addExamples, EXAMPLE_NAME } from '../../server/examples.ts'
import { createGate } from '../../server/gate.ts'
import { isPreview, readPreviewSettings } from '../../server/preview-settings.ts'
import { loadProfile } from '../../server/profile.ts'
import { start } from '../../server/start.ts'
import { currentAge } from '../../shared/ages.ts'
import type { ProfileAnswer } from '../../shared/profile.ts'
import viteConfig from '../../vite.config.ts'
import { openApp } from './test-app.ts'
import { tempFolder } from './temp-folder.ts'

const CODE = 'test-code-42'
const TAILNET = 'my-mac.tail1234.ts.net'
const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' }

afterEach(() => vi.unstubAllEnvs())

async function openPreview() {
  const clientDir = tempFolder()
  mkdirSync(path.join(clientDir, 'assets'))
  writeFileSync(path.join(clientDir, 'index.html'), '<title>the app</title><script>inline()</script>')
  writeFileSync(path.join(clientDir, 'assets/app.js'), 'the script')
  const opened = await openApp(undefined, { clientDir, gate: createGate(CODE, 1) })
  addExamples(opened.context, opened.screens)
  const signIn = (code = CODE, headers: Record<string, string> = {}) =>
    opened.ask('POST', '/', { ...FORM, ...headers }, new URLSearchParams({ code }).toString())
  const cookie = async () => (await signIn()).headers.get('Set-Cookie')!.split(';')[0]!
  return { ...opened, signIn, cookie }
}

async function expectLocked(answer: Response) {
  expect(answer.status).toBe(401)
  const body = await answer.text()
  expect(body).toContain('name="code"')
  for (const secret of [EXAMPLE_NAME, 'the app', 'the script', CODE]) expect(body).not.toContain(secret)
}

describe('before the code', () => {
  test('no page, data or file is served', async () => {
    const { ask } = await openPreview()
    for (const address of [
      '/', '/now', '/nothing', '/index.html', '/assets/app.js', '/api/profile', '/api/content', '/api/nothing',
      // What Vite would serve.
      '/@vite/client', '/@fs/etc/hosts', '/app/root.tsx', '/server/gate.ts', '/__manifest',
    ]) {
      await expectLocked(await ask('GET', address))
    }
    expect((await ask('HEAD', '/now')).status).toBe(401)
  })

  test('nothing is changed', async () => {
    const { ask, saveProfile, cookie } = await openPreview()
    await expectLocked(await saveProfile({ name: 'X', birthDate: '', dueDate: '' }))
    await expectLocked(await ask('POST', '/api/profile'))
    await expectLocked(await ask('DELETE', '/api/memories/1'))
    const memories = await ask('GET', '/api/memories', { Cookie: await cookie() })
    expect(((await memories.json()) as { entries: object[] }).entries).toHaveLength(4)
    const answer = await ask('GET', '/api/profile', { Cookie: await cookie() })
    expect(((await answer.json()) as ProfileAnswer).name).toBe(EXAMPLE_NAME)
  })

  test('wrong codes and cookies are refused', async () => {
    const { ask, signIn } = await openPreview()
    for (const code of ['wrong', '', 'é', `${CODE}x`]) {
      const answer = await signIn(code)
      expect(answer.headers.get('Set-Cookie')).toBeNull()
      expect(await answer.clone().text()).toContain('not right')
      await expectLocked(answer)
    }
    await expectLocked(await ask('POST', '/'))
    for (const value of ['', 'wrong', CODE, 'é', '%E9']) {
      await expectLocked(await ask('GET', '/now', { Cookie: `preview_session_1=${value}` }))
    }
  })

  test('a large body is refused, also one that does not say its size', async () => {
    const { app, ask } = await openPreview()
    expect((await ask('POST', '/', { ...FORM, 'Content-Length': '5000' }, 'code=x')).status).toBe(413)
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('x'.repeat(5000)))
        controller.close()
      },
    })
    const request = new Request('http://localhost/', { method: 'POST', headers: { Host: 'localhost' }, body, duplex: 'half' } as RequestInit)
    expect((await app.request(request)).status).toBe(413)
  })
})

test('the code opens the app', async () => {
  const { ask, signIn, cookie } = await openPreview()
  const answer = await signIn(` ${CODE} `)
  expect([answer.status, answer.headers.get('Location')]).toEqual([303, '/'])
  const set = answer.headers.get('Set-Cookie')!
  expect(set).toContain('HttpOnly')
  expect(set).toContain('SameSite=Lax')
  expect(set).not.toContain('Secure')
  expect(set).not.toContain(CODE)

  const Cookie = `other=a b; ${await cookie()}`
  const page = await ask('GET', '/now', { Cookie })
  expect(page.status).toBe(200)
  expect(await page.text()).toContain('the app')
  // Exactly the scripts of the build may run inline.
  expect(page.headers.get('Content-Security-Policy')).toMatch(/script-src 'self' 'sha256-[\w+/=]+';/)
  expect(await (await ask('GET', '/assets/app.js', { Cookie })).text()).toBe('the script')
  expect((await ask('GET', '/assets/gone.js', { Cookie })).status).toBe(404)
  // A double tap on the form's button.
  expect((await signIn(CODE, { Cookie })).status).toBe(303)
})

test('a restart asks for the code again', async () => {
  const [first, second] = [await openPreview(), await openPreview()]
  await expectLocked(await second.ask('GET', '/now', { Cookie: await first.cookie() }))
})

test('the private Tailscale address works and other names do not', async () => {
  const { ask, signIn, cookie } = await openPreview()
  const viaTailscale = await signIn(CODE, { Host: TAILNET, Origin: `https://${TAILNET}`, 'X-Forwarded-Proto': 'https' })
  expect(viaTailscale.status).toBe(303)
  expect(viaTailscale.headers.get('Set-Cookie')).toContain('Secure')

  const Cookie = await cookie()
  for (const Host of [TAILNET, `${TAILNET}:8443`, '100.64.0.1', '100.127.255.254:9000', '[fd7a:115c:a1e0::1]:9000', 'localhost']) {
    expect((await ask('GET', '/now', { Host, Cookie })).status, Host).toBe(200)
  }
  for (const Host of [
    'evil.example', 'ts.net.evil.example', 'evilts.net', 'ts.net', '100.1.2.3', '100.128.0.1', '192.168.1.5',
    '[fd7a:115c:a1e1::1]', `${TAILNET}@evil.example`, `evil.example/${TAILNET}`, '',
  ]) {
    expect((await ask('GET', '/now', { Host, Cookie })).status, Host).toBe(403)
    const before = await ask('GET', '/now', { Host })
    expect(before.status, Host).toBe(403)
    expect(await before.text()).not.toContain('<')
  }
})

test('requests from other sites are refused', async () => {
  const { signIn, saveProfile, cookie, ask } = await openPreview()
  const Cookie = await cookie()
  const sent = { name: 'Changed', birthDate: '', dueDate: '' }
  for (const Origin of ['https://evil.example', 'null', 'https://other.tail1234.ts.net']) {
    expect((await saveProfile(sent, { Host: TAILNET, Origin, Cookie })).status, Origin).toBe(403)
    expect((await signIn(CODE, { Host: TAILNET, Origin })).status, Origin).toBe(403)
  }
  expect(await (await ask('GET', '/api/profile', { Cookie })).text()).not.toContain('Changed')
  expect((await saveProfile(sent, { Host: TAILNET, Origin: `https://${TAILNET}`, Cookie })).status).toBe(200)
})

// tests/test_preview.py: test_the_age_is_right_on_any_day, test_every_screen_has_made_up_data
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
  const GOOD = { PREVIEW: '1', PORT: '8123', HOME: '/some/home', PREVIEW_CODE: CODE }

  test('come from the environment', () => {
    expect(readPreviewSettings(GOOD)).toEqual({ port: 8123, dataDir: '/some/home/preview-data', code: CODE })
    expect([undefined, '', '0'].map((PREVIEW) => isPreview({ PREVIEW }))).toEqual([false, false, false])
  })

  test.each([
    ['PREVIEW_CODE', [undefined, '', '  ']],
    ['PORT', [undefined, '', '0', 'x', '70000']],
    ['HOME', [undefined, '', 'relative']],
  ])('it does not start without %s', async (name, values) => {
    for (const value of values) {
      await expect(start([], { ...GOOD, [name]: value })).rejects.toThrow(name)
    }
  })
})

test('Vite, which asks for no code, never serves a preview', () => {
  const config = viteConfig as (env: { command: string; mode: string }) => unknown
  vi.stubEnv('PREVIEW', '1')
  expect(() => config({ command: 'serve', mode: 'development' })).toThrow('never served by Vite')
})
