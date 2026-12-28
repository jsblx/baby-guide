// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'

const web = path.resolve(import.meta.dirname, '../..')

afterEach(() => {
  cleanup()
  vi.doUnmock('../../shared/config.ts')
  vi.resetModules()
  vi.unstubAllGlobals()
})

test('no other file spells the name', async () => {
  const { APP_NAME } = await vi.importActual<typeof import('../../shared/config.ts')>('../../shared/config.ts')
  const name = APP_NAME.toLowerCase()
  const variants = new Set(['', ' ', '-', '_'].map((joint) => name.replaceAll(' ', joint)))
  const skipped = ['node_modules', 'build', 'data', '.react-router', 'test-results', 'playwright-report']
  const found = readdirSync(web, { withFileTypes: true })
    .filter((entry) => !skipped.includes(entry.name))
    .flatMap((entry) =>
      entry.isDirectory()
        ? readdirSync(path.join(web, entry.name), { withFileTypes: true, recursive: true })
        : [entry],
    )
    .filter((entry) => entry.isFile() && !entry.parentPath.includes('node_modules'))
    .flatMap((entry) => {
      const file = path.join(entry.parentPath, entry.name)
      const text = readFileSync(file, 'utf8').toLowerCase()
      const count = [...variants].reduce((sum, variant) => sum + text.split(variant).length - 1, 0)
      return count ? [[path.relative(web, file), count]] : []
    })
  expect(found, 'import APP_NAME from shared/config.ts instead').toEqual([['shared/config.ts', 1]])
})

// tests/test_app_name.py: test_changing_the_name_changes_every_page, test_command_line_help_uses_the_name
test('changing the name changes the settings, the page for an unknown address and the help', async () => {
  vi.resetModules()
  vi.doMock('../../shared/config.ts', () => ({ APP_NAME: 'Renamed <App>' }))
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ name: '', birthDate: null, dueDate: null, age: null })))
  const [{ default: Settings }, { default: NotFound }, { createClient }, { QueryClientProvider }, { HELP }] = await Promise.all([
    import('../../app/screens/settings/page.tsx'),
    import('../../app/not-found.tsx'),
    import('../../app/data/client.ts'),
    import('@tanstack/react-query'),
    import('../../server/start.ts'),
  ])
  render(<QueryClientProvider client={createClient()}><Settings /></QueryClientProvider>)
  expect(await screen.findByText(/^Renamed <App> keeps this/)).toBeTruthy()
  render(<MemoryRouter><NotFound /></MemoryRouter>)
  expect(screen.getByRole('link', { name: 'Back to Renamed <App>' }).getAttribute('href')).toBe('/')
  expect(HELP).toContain('Run Renamed <App>.')
})

test('changing the name changes the header, the titles and the sign-in form', async () => {
  vi.resetModules()
  vi.doMock('../../shared/config.ts', () => ({ APP_NAME: 'Renamed <App>' }))
  const [{ Shell }, { titleMeta }, { createGate }, { Hono }] = await Promise.all([
    import('../../app/components/Shell.tsx'),
    import('../../app/components/Page.tsx'),
    import('../../server/gate.ts'),
    import('hono'),
  ])
  render(<MemoryRouter><Shell /></MemoryRouter>)
  expect(screen.getByRole('banner').textContent).toBe('Renamed <App>')
  expect(titleMeta('Now')).toEqual([{ title: 'Now · Renamed <App>' }])
  const gate = createGate('code', 1)
  const form = await new Hono().get('/', (c) => gate.form(c)).request('/')
  expect(await form.text()).toContain('<title>Preview · Renamed &lt;App&gt;</title>')
})
