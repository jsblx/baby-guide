import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from 'vitest'
import { coreMigrations } from '../../server/database.ts'
import { screensDir } from '../../server/screens.ts'
import type { Content } from '../../shared/content.ts'
import { openApp } from './test-app.ts'
import { tempFolder } from './temp-folder.ts'

// These run the Python app itself, so they need python3.
const repository = path.resolve(import.meta.dirname, '../../..')

function python(code: string, ...args: string[]) {
  return execFileSync('python3', ['-c', code, ...args], {
    cwd: repository,
    encoding: 'utf8',
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
  })
}

const FILL = `
import shutil, sys
from pathlib import Path
from urllib.parse import urlencode
from app.application import App
data = Path(sys.argv[1])
(data / "content").mkdir(parents=True)
shutil.copy("tests/fixtures/content/sample.json", data / "content")
app = App(data)
def post(path, **fields):
    form = {"Content-Type": "application/x-www-form-urlencoded"}
    answer = app.handle("POST", path, "", form, urlencode(fields).encode())
    assert answer.status == 303, (path, answer.status)
post("/settings", name="Example Zoë", birth_date="2026-09-28", due_date="2026-10-01")
post("/memories/new", title="Made-up first", happened_on="2026-12-01", note="Two\\nlines", milestone_id="")
conn = __import__("sqlite3").connect(app.database)
with conn:
    conn.execute("INSERT INTO milestones_tick (milestone_id, ticked_on, title) VALUES ('sample-milestone-movement', '2026-12-02', 'Kept')")
conn.close()
`

const SHOW = `
import sys
from app.application import App
app = App(sys.argv[1])
for page in ("/settings", "/memories"):
    print(app.handle("GET", page).body.decode())
`

test('a data folder of the Python app is read as it is, and that app can still use it afterwards', async () => {
  const dataDir = path.join(tempFolder(), 'data')
  python(FILL, dataDir)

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
  const pages = python(SHOW, dataDir)
  expect(pages).toContain('Changed here')
  expect(pages).toContain('Made-up first')
})

test('the Python app can open a data folder that was made here', async () => {
  const dataDir = path.join(tempFolder(), 'data')
  const { saveProfile, context } = await openApp(dataDir)
  await saveProfile({ name: 'Made here', birthDate: '', dueDate: null })
  context.db.close()
  expect(python(SHOW, dataDir)).toContain('Made here')
})

const DELETE = `
import sys
from app.application import App
form = {"Content-Type": "application/x-www-form-urlencoded"}
answer = App(sys.argv[1]).handle("POST", "/memories/1/delete", "", form, b"confirm=yes")
assert answer.status == 303, answer.status
`

test('a memory that the Python app deletes takes along the photos added here', async () => {
  const dataDir = path.join(tempFolder(), 'data')
  python(FILL, dataDir)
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
  expect(python(SHOW, dataDir)).toContain('With a photo')
  python(DELETE, dataDir)
  expect(count()).toBe(0)
})

test('what both apps have uses the same migrations, under the same names', () => {
  const compare = (python: string, here: string) => {
    if (!existsSync(python)) return
    for (const name of readdirSync(python).filter((name) => name.endsWith('.sql'))) {
      const copy = path.join(here, name)
      expect(existsSync(copy) && readFileSync(copy, 'utf8'), copy).toBe(readFileSync(path.join(python, name), 'utf8'))
    }
  }
  compare(path.join(repository, 'app/migrations'), coreMigrations)
  for (const screen of readdirSync(screensDir)) {
    const here = path.join(screensDir, screen, 'migrations')
    // A screen that is not rebuilt yet has none.
    if (existsSync(here)) compare(path.join(repository, 'app/screens', screen, 'migrations'), here)
  }
})
