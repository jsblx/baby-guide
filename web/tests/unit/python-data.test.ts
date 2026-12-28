import { copyFileSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vitest'
import { coreMigrations } from '../../server/database.ts'
import { screensDir } from '../../server/screens.ts'
import type { Content } from '../../shared/content.ts'
import { openApp } from './test-app.ts'
import { tempFolder } from './temp-folder.ts'

// Data folders of the Python app, which this app replaced: families have them. What that app made and
// did was recorded when it was removed.
const fixtures = path.resolve(import.meta.dirname, '../fixtures/python')

/** The data folder that the Python app made, with content its updater had fetched. */
function pythonData() {
  const dataDir = path.join(tempFolder(), 'data')
  mkdirSync(path.join(dataDir, 'content'), { recursive: true })
  copyFileSync(path.resolve(import.meta.dirname, '../samples/sample.json'), path.join(dataDir, 'content/sample.json'))
  const db = new DatabaseSync(path.join(dataDir, 'app.db'))
  db.exec(readFileSync(path.join(fixtures, 'data.sql'), 'utf8'))
  db.close()
  return dataDir
}

/** Works on the database as the Python app did, with the statements of that app. */
function asPython<T>(dataDir: string, work: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(path.join(dataDir, 'app.db'), { enableForeignKeyConstraints: true })
  try {
    // At its start it applied each migration of its own that was not noted here as done.
    const done = db.prepare('SELECT 1 FROM schema_migrations WHERE feature = ? AND number = ?')
    for (const feature of readdirSync(path.join(fixtures, 'migrations'))) {
      for (const name of readdirSync(path.join(fixtures, 'migrations', feature))) {
        expect(done.get(feature, Number(name.slice(0, 4))), `${feature} ${name}`).toBeDefined()
      }
    }
    return work(db)
  } finally {
    db.close()
  }
}

/** What its settings and memories screens read. */
const shownByPython = (dataDir: string) =>
  asPython(dataDir, (db) => ({
    profile: { ...db.prepare('SELECT name, birth_date, due_date FROM profile WHERE id = 1').get() },
    memories: db.prepare('SELECT * FROM memories_entry ORDER BY happened_on DESC, id DESC').all().map((row) => ({ ...row })),
  }))

test('a data folder of the Python app is read as it is, and that app can still use it afterwards', async () => {
  const dataDir = pythonData()

  const { get, saveProfile, context } = await openApp(dataDir)
  const profile = { name: 'Example Zoë', birthDate: '2026-09-28', dueDate: '2026-10-01' }
  expect(await get('/api/profile')).toEqual({ ...profile, age: { text: '3 months old', born: true, months: 3, days: 91 } })
  // What the updater of the Python app fetched is in its data folder.
  expect((await get<Content>('/api/content')).milestones.map(({ id }) => id)).toContain('sample-milestone-movement')

  // Nothing else that was entered is touched, also not by a save.
  expect((await saveProfile({ ...profile, name: 'Changed here' })).status).toBe(200)
  expect({ ...context.db.prepare('SELECT title, happened_on, note FROM memories_entry').get() }).toEqual({
    title: 'Made-up first',
    happened_on: '2026-12-01',
    note: 'Two\nlines',
  })
  expect({ ...context.db.prepare('SELECT milestone_id, ticked_on, title FROM milestones_tick').get() }).toEqual({
    milestone_id: 'sample-milestone-movement',
    ticked_on: '2026-12-02',
    title: 'Kept',
  })

  context.db.close()
  expect(shownByPython(dataDir)).toEqual({
    profile: { name: 'Changed here', birth_date: '2026-09-28', due_date: '2026-10-01' },
    memories: [{ id: 1, title: 'Made-up first', happened_on: '2026-12-01', note: 'Two\nlines', milestone_id: null }],
  })
})

test('the Python app can open a data folder that was made here', async () => {
  const dataDir = path.join(tempFolder(), 'data')
  const { saveProfile, context } = await openApp(dataDir)
  await saveProfile({ name: 'Made here', birthDate: '', dueDate: null })
  context.db.close()
  expect(shownByPython(dataDir)).toEqual({ profile: { name: 'Made here', birth_date: null, due_date: null }, memories: [] })
})

test('a memory that the Python app deletes takes along the photos added here', async () => {
  const dataDir = pythonData()
  const { app, context } = await openApp(dataDir)
  const form = new FormData()
  for (const [name, value] of [['title', 'With a photo'], ['happenedOn', '2026-12-01'], ['note', ''], ['milestoneId', '']] as const) {
    form.append(name, value)
  }
  form.append('photos', new File([new Uint8Array([0xff, 0xd8, 0xff])], 'photo.jpg'))
  const saved = await app.request('http://localhost/api/memories/1', { method: 'PUT', headers: { Host: 'localhost' }, body: form })
  expect(saved.status).toBe(200)
  const count = () => context.db.prepare('SELECT count(*) AS n FROM memories_photo').get()!.n
  expect(count()).toBe(1)
  expect(shownByPython(dataDir).memories.map(({ title }) => title)).toEqual(['With a photo'])
  asPython(dataDir, (db) => db.prepare('DELETE FROM memories_entry WHERE id = ?').run(1))
  expect(count()).toBe(0)
})

test('what both apps have uses the same migrations, under the same names', () => {
  const features = readdirSync(path.join(fixtures, 'migrations'))
  expect(features).toEqual(['core', 'memories', 'milestones'])
  for (const feature of features) {
    const recorded = path.join(fixtures, 'migrations', feature)
    const here = feature === 'core' ? coreMigrations : path.join(screensDir, feature, 'migrations')
    for (const name of readdirSync(recorded)) {
      expect(readFileSync(path.join(here, name), 'utf8'), `${feature} ${name}`).toBe(readFileSync(path.join(recorded, name), 'utf8'))
    }
  }
})
