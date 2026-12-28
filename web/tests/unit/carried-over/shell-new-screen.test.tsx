import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, onTestFinished, test, vi } from 'vitest'
import type * as AppModule from '../../../server/app.ts'
import type * as DatabaseModule from '../../../server/database.ts'
import type * as ScreensModule from '../../../server/screens.ts'
import { copyOfWeb } from '../copy-of-web.ts'
import { makeBuild } from '../real-server.ts'
import { tempFolder } from '../temp-folder.ts'

// It belongs to shell.test.tsx, but runs without a browser's environment: there, files of the copy cannot be loaded.

// A screen is added by creating its folder, without editing shared files.
describe('NewScreenTest', () => {
  test('test_a_new_package_brings_its_route_template_and_table', async () => {
    const copy = copyOfWeb()
    const diary = path.join(copy, 'app/screens/diary')
    mkdirSync(path.join(diary, 'migrations'), { recursive: true })
    writeFileSync(path.join(diary, 'screen.tsx'), "export default { title: 'Diary', order: 1, icon: <path d=\"M0 0\" /> }")
    writeFileSync(
      path.join(diary, 'page.$word.tsx'),
      `import { useQuery } from '@tanstack/react-query'
      import { useParams } from 'react-router'
      import { api } from '../../data/api.ts'
      export default function Diary() {
        const { word } = useParams()
        const { data } = useQuery({ queryKey: ['diary'], queryFn: () => api('GET', 'diary/' + encodeURIComponent(word)) })
        return data ? <p>{data.word}</p> : null
      }`,
    )
    writeFileSync(
      path.join(diary, 'api.server.ts'),
      `export default {
        addRoutes(api, { db }) {
          api.get('/:word', (c) => {
            db.prepare('INSERT INTO diary_entry (word) VALUES (?)').run(c.req.param('word'))
            return c.json(db.prepare('SELECT word FROM diary_entry').get())
          })
        },
      }`,
    )
    writeFileSync(path.join(diary, 'migrations/0001_entry.sql'), 'CREATE TABLE diary_entry (word TEXT);')

    // All of it as it is in the copy.
    const load = <T,>(file: string) => import(/* @vite-ignore */ path.join(copy, file)) as Promise<T>
    const { findScreens } = await load<typeof ScreensModule>('server/screens.ts')
    const { createApp } = await load<typeof AppModule>('server/app.ts')
    const { migrate, openDatabase, CORE_FEATURE, coreMigrations } = await load<typeof DatabaseModule>('server/database.ts')
    const screens = await findScreens()
    const db = openDatabase(path.join(tempFolder(), 'app.db'))
    onTestFinished(() => db.close())
    migrate(db, [{ name: CORE_FEATURE, migrations: coreMigrations }, ...screens])
    const server = createApp({
      db, screens, dataDir: '', today: () => '2026-12-28', content: { milestones: [], activities: [], notes: [], links: [] }, clientDir: makeBuild(),
    })
    const ask = async (address: string) => server.request(`http://localhost${address}`, { headers: { Host: 'localhost' } })
    expect((await ask('/diary/%3Cb%3E')).status).toBe(200)

    const { default: routes } = await load<{ default: { path?: string; file: string }[] }>('app/routes.ts')
    const route = routes.find(({ file }) => file.startsWith('screens/diary/'))!
    expect(route.path).toBe('diary/:word')
    const { default: Diary } = await load<{ default: () => null }>(`app/${route.file}`)
    const { createClient } = await load<{ createClient: () => QueryClient }>('app/data/client.ts')
    const { api } = await load<{ api: (method: string, address: string) => Promise<unknown> }>('app/data/api.ts')
    vi.stubGlobal('fetch', ask)
    onTestFinished(() => void vi.unstubAllGlobals())
    const client = createClient()
    await client.prefetchQuery({ queryKey: ['diary'], queryFn: () => api('GET', 'diary/%3Cb%3E') })
    const page = (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/diary/%3Cb%3E']}>
          <Routes><Route path={route.path} element={<Diary />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>
    )
    expect(renderToStaticMarkup(page)).toContain('<p>&lt;b&gt;</p>')
    const { Shell } = await load<{ Shell: () => null }>('app/components/Shell.tsx')
    expect(renderToStaticMarkup(<MemoryRouter><Shell /></MemoryRouter>)).toContain('href="/diary"')
  })
})
