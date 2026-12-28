// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'

const web = path.resolve(import.meta.dirname, '../../..')
const CONFIG = '../../../shared/config.ts'

afterEach(() => {
  vi.doUnmock(CONFIG)
  vi.resetModules()
})

/** Everything loaded anew, with another name. */
async function renamed(name: string) {
  vi.resetModules()
  vi.doMock(CONFIG, () => ({ APP_NAME: name }))
  const { openCase, only } = await import('./support.tsx')
  return { openCase, only }
}

describe('AppNameTest', () => {
  test('test_changing_the_name_changes_every_page', async () => {
    const { APP_NAME: old } = await vi.importActual<{ APP_NAME: string }>(CONFIG)
    const name = 'Renamed <App> & Co'
    const escaped = 'Renamed &lt;App&gt; &amp; Co'
    const { openCase, only } = await renamed(name)
    const app = await openCase()
    const screens = app.now().screens.map((screen) => `/${screen.name}`)
    expect(screens).toHaveLength(5)
    for (const address of [...screens, '/no-such-page']) {
      const page = await app.page(address)
      expect(page.title, address).toMatch(/.+ · Renamed <App> & Co$/)
      expect(only(page.body, 'span.app-name').outerHTML).toBe(`<span class="app-name">${escaped}</span>`)
      expect(only(document, 'meta[name="apple-mobile-web-app-title"]').getAttribute('content')).toBe(name)
      const everything = document.documentElement.outerHTML
      expect(everything, address).not.toContain(old)
      // The name is escaped. In an attribute only "&" has to be, so those are looked at above.
      expect(page.html, address).not.toContain(name)
    }
    expect((await app.page('/settings')).html).toContain(`${escaped} keeps this`)
    expect((await app.page('/no-such-page')).html).toContain(`Back to ${escaped}`)
  })

  test('test_command_line_help_uses_the_name', async () => {
    await renamed('Renamed App')
    const { HELP } = await import('../../../server/start.ts')
    expect(HELP).toContain('Run Renamed App.')
    // "--help" writes it and ends, without starting anything.
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('ended')
    })
    const log = vi.spyOn(console, 'log').mockReturnValue()
    vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'main.ts', '--help'])
    await expect(import('../../../server/main.ts')).rejects.toThrow('ended')
    expect(exit.mock.calls).toEqual([[]])
    expect(log.mock.calls).toEqual([[HELP]])
    vi.restoreAllMocks()
  })
})

describe('NameIsSetOnceTest', () => {
  test('test_no_other_file_of_the_app_spells_the_name', async () => {
    const { APP_NAME } = await vi.importActual<{ APP_NAME: string }>(CONFIG)
    const name = APP_NAME.toLowerCase()
    const variants = new Set([name, ...['', '-', '_'].map((joint) => name.replaceAll(' ', joint))])
    const found: Record<string, number> = {}
    for (const folder of ['app', 'content', 'scripts', 'server', 'shared', 'update']) {
      for (const entry of readdirSync(path.join(web, folder), { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue
        const file = path.join(entry.parentPath, entry.name)
        const text = readFileSync(file, 'utf8').toLowerCase()
        const count = [...variants].reduce((sum, variant) => sum + text.split(variant).length - 1, 0)
        if (count) found[path.relative(web, file)] = count
      }
    }
    expect(found, 'import APP_NAME from shared/config.ts instead').toEqual({ 'shared/config.ts': 1 })
  })
})
