// @vitest-environment jsdom
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { screensDir } from '../../../server/screens.ts'
import { start } from '../../../server/start.ts'
import { freePort, makeBuild, raw, SECRET } from '../real-server.ts'
import { tempFolder } from '../temp-folder.ts'
import { hrefs, only, openCase, type Case } from './support.tsx'

const BAR = ['now', 'milestones', 'memories', 'ideas']
const styles = path.resolve(import.meta.dirname, '../../../app/styles/global.css')

describe('ShellTest', () => {
  let app: Case
  beforeEach(async () => {
    app = await openCase()
  })

  test('test_bottom_bar_has_the_four_screens_in_order', async () => {
    for (const name of BAR) {
      const { body } = await app.page(`/${name}`)
      const bar = only(body, 'nav.bottom-bar')
      expect(hrefs(bar)).toEqual(BAR.map((other) => `/${other}`))
      expect([...bar.querySelectorAll('[aria-current=page]')].map((link) => link.getAttribute('href'))).toEqual([`/${name}`])
      expect(hrefs(only(body, 'header'))).toContain('/settings')
    }
  })

  test('test_each_screen_has_its_own_template_and_styles', async () => {
    const { screens } = app.now()
    expect(screens).toHaveLength(5)
    for (const { name } of screens) {
      const page = path.join(screensDir, name, 'page.tsx')
      expect(existsSync(page), name).toBe(true)
      expect(readFileSync(page, 'utf8'), name).toContain("import styles from './page.module.css'")
      expect(existsSync(path.join(screensDir, name, 'page.module.css')), name).toBe(true)
    }
    // The build puts them together in its assets.
    const answer = await app.ask('GET', '/assets/app.css')
    expect(answer.status).toBe(200)
    expect(answer.headers.get('Content-Type')).toContain('text/css')
  })

  test('test_pages_are_set_up_for_phones_and_dark_mode', async () => {
    await app.page('/now')
    const viewport = only(document, 'meta[name=viewport]').getAttribute('content')
    expect(viewport).toContain('width=device-width')
    expect(viewport).toContain('viewport-fit=cover')
    const text = readFileSync(styles, 'utf8')
    expect(text).toContain('prefers-color-scheme: dark')
    expect(text).toContain('safe-area-inset-bottom')
  })

  test('test_root_goes_to_now', async () => {
    const { body, title } = await app.page('/')
    expect(only(body, 'h1').textContent).toBe('Now')
    expect(title).toMatch(/^Now · /)
    expect(only(body, 'nav.bottom-bar [aria-current=page]').getAttribute('href')).toBe('/now')
  })

  test('test_unknown_pages_and_methods', async () => {
    for (const address of ['/nothing', '/now/nothing']) {
      // The page is part of the app here, so it is the page that says so.
      expect(only((await app.page(address)).body, 'h1').textContent, address).toBe('Page not found')
      expect((await app.ask('GET', `/api${address}`)).status, address).toBe(404)
    }
    // The Python app said 405.
    expect((await app.ask('POST', '/now')).status).toBe(404)
  })

  test('test_static_files_stay_inside_their_folder', async () => {
    const log = vi.spyOn(console, 'log').mockReturnValue()
    onTestFinished(() => log.mockRestore())
    // makeBuild() puts secret.txt beside the folder that is served.
    const args = ['--port', String(await freePort()), '--data-dir', path.join(tempFolder(), 'data')]
    const server = await start(args, {}, { buildDir: makeBuild() })
    onTestFinished(() => void server.close())
    const port = Number(args[1])
    const asset = async () => {
      const { status, body } = await raw(port, '/assets/app.js')
      expect([status, body]).toEqual([200, 'the script'])
    }
    await asset()
    for (const address of [
      // As in the Python app, for the folder that is served here.
      '/assets/../../secret.txt',
      '/assets/..%2F..%2Fsecret.txt',
      '/assets/../../../client/../secret.txt',
      '/../secret.txt',
      '/assets/%2E%2E/%2E%2E/secret.txt',
      '/assets/%2E%2E%2F%2E%2E%2Fsecret.txt',
      '/%2E%2E/secret.txt',
      '/assets/%00.css',
      '/assets/nobody/styles.css',
      // An encoded backslash, as for Windows, and the end of a text in C.
      '/assets/..%5C..%5Csecret.txt',
      '/..%5Csecret.txt',
      '/..%2Fsecret.txt%00',
      '/assets/..%2F..%2Fsecret.txt%00.css',
      '/assets/app.js%00',
      // Word for word as in the Python app.
      '/static/shared/../config.py',
      '/static/shared/..%2F..%2Fapp%2Fstatic%2Fbase.py',
      '/static/now/../__init__.py',
      '/static/now/../../settings/static/styles.css',
      '/static/now/%2E%2E/icon.svg',
      '/static/shared/%00.css',
      '/static/nobody/styles.css',
    ]) {
      const { status, body } = await raw(port, address)
      expect(body, address).not.toContain(SECRET)
      // Dots that are a whole step of the path are refused even earlier, as no address at all.
      expect(status, address).toBe(/\/%2E%2E\//.test(address) ? 400 : 404)
    }
    await asset()
  })
})
