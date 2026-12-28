import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from 'vitest'
import { migrate } from '../../server/database.ts'
import { addExamples, EXAMPLE_NAME } from '../../server/examples.ts'
import { createApp } from '../../server/app.ts'
import { loadProfile, saveProfile } from '../../server/profile.ts'
import { findScreens } from '../../server/screens.ts'
import routes from '../../app/routes.ts'
import { openApp } from './test-app.ts'
import { tempFolder } from './temp-folder.ts'

test('every screen has its own module and address', async () => {
  const names = (await findScreens()).map(({ name }) => name)
  expect(names).toEqual(expect.arrayContaining(['now', 'milestones', 'memories', 'ideas', 'settings']))
  const paths = routes.map(({ path }) => path)
  expect(paths).toEqual(expect.arrayContaining(names))
})

test('a new folder brings its routes, table and made-up data, without an edit of a shared file', async () => {
  const folder = tempFolder()
  const diary = path.join(folder, 'diary')
  mkdirSync(path.join(diary, 'migrations'), { recursive: true })
  writeFileSync(path.join(diary, 'migrations/0001_entry.sql'), 'CREATE TABLE diary_entry (word TEXT);')
  writeFileSync(
    path.join(diary, 'api.server.ts'),
    `export default {
      addRoutes(api, { db }) {
        api.get('/words', (c) => c.json(db.prepare('SELECT word FROM diary_entry').all()))
      },
      addExamples({ db, profile }) {
        db.prepare('INSERT INTO diary_entry VALUES (?)').run(profile.name)
      },
    }`,
  )
  const { context } = await openApp()
  const screens = await findScreens(folder)
  migrate(context.db, screens)
  addExamples(context, screens)
  const answer = await createApp({ ...context, screens }).request('/api/diary/words', { headers: { Host: 'localhost' } })
  expect(await answer.json()).toEqual([{ word: EXAMPLE_NAME }])
})

test('names that the server uses itself are refused', async () => {
  for (const name of ['profile', 'core', 'Upper']) {
    const folder = tempFolder()
    mkdirSync(path.join(folder, name))
    await expect(findScreens(folder)).rejects.toThrow(name)
  }
})

test('made-up data is added once, and never to a filled database', async () => {
  const { context, screens } = await openApp()
  addExamples(context, screens)
  expect(loadProfile(context.db)).toEqual({ name: EXAMPLE_NAME, birthDate: '2026-06-18', dueDate: null })
  const cleared = { name: '', birthDate: null, dueDate: null }
  saveProfile(context.db, cleared)
  addExamples(context, screens)
  expect(loadProfile(context.db)).toEqual(cleared)

  // One that the preview of the Python app filled.
  const older = await openApp()
  saveProfile(older.context.db, { ...cleared, name: 'Already there' })
  addExamples(older.context, older.screens)
  expect(loadProfile(older.context.db).name).toBe('Already there')
})
