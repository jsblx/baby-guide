import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { beforeEach, expect, onTestFinished, test } from 'vitest'
import { CORE_FEATURE, coreMigrations, migrate, openDatabase } from '../../server/database.ts'
import { openApp } from './test-app.ts'
import { tempFolder } from './temp-folder.ts'

let root: string
let db: ReturnType<typeof openDatabase>

beforeEach(() => {
  root = tempFolder()
  db = openDatabase(path.join(root, 'test.db'))
  onTestFinished(() => db.close())
})

function write(feature: string, name: string, sql: string) {
  mkdirSync(path.join(root, feature), { recursive: true })
  writeFileSync(path.join(root, feature, name), sql)
}
const run = (...features: string[]) =>
  migrate(db, features.map((name) => ({ name, migrations: path.join(root, name) })))
const all = (sql: string) => db.prepare(sql).all().map((row) => ({ ...row }))

test('each feature numbers its own files, and each file runs once', () => {
  write('one', '0001_a.sql', "CREATE TABLE one_a (x); INSERT INTO one_a VALUES (';');")
  write('two', '0001_a.sql', 'CREATE TABLE two_a (x);')
  expect(run('one', 'two', 'without-any')).toEqual(['one 1', 'two 1'])
  expect(run('one', 'two')).toEqual([])
  write('one', '0002_b.sql', 'ALTER TABLE one_a ADD COLUMN y; -- comment at the end')
  expect(run('one', 'two')).toEqual(['one 2'])
  expect(all('SELECT x, y FROM one_a')).toEqual([{ x: ';', y: null }])
})

test('a migration that fails changes nothing', () => {
  write('one', '0001_a.sql', 'CREATE TABLE one_a (x); CREATE TABLE oops (;')
  expect(() => run('one')).toThrow('0001_a.sql')
  expect(all("SELECT name FROM sqlite_master WHERE name = 'one_a'")).toEqual([])
  expect(all('SELECT * FROM schema_migrations')).toEqual([])
})

test('rebuilding a table keeps what refers to it, and broken references are refused', () => {
  write('one', '0001_a.sql', `CREATE TABLE p (id INTEGER PRIMARY KEY); INSERT INTO p VALUES (1);
    CREATE TABLE c (p REFERENCES p(id) ON DELETE CASCADE); INSERT INTO c VALUES (1);`)
  write('one', '0002_b.sql', `CREATE TABLE p2 (id INTEGER PRIMARY KEY); INSERT INTO p2 SELECT id FROM p;
    DROP TABLE p; ALTER TABLE p2 RENAME TO p;`)
  run('one')
  expect(all('SELECT p FROM c')).toEqual([{ p: 1 }])
  expect(() => db.exec('INSERT INTO c VALUES (9)')).toThrow('FOREIGN KEY')
  write('one', '0003_c.sql', 'INSERT INTO c VALUES (9);')
  expect(() => run('one')).toThrow('broken references')
  expect(all('SELECT p FROM c')).toEqual([{ p: 1 }])
})

// tests/test_memories.py: test_a_database_from_before_this_screen_is_upgraded_and_keeps_its_profile
test('a database from before the screens is upgraded and keeps its profile', async () => {
  const dataDir = path.join(root, 'data')
  mkdirSync(dataDir)
  const old = openDatabase(path.join(dataDir, 'app.db'))
  migrate(old, [{ name: CORE_FEATURE, migrations: coreMigrations }])
  old.exec("INSERT INTO profile (id, name) VALUES (1, 'Sam')")
  old.close()
  const { get } = await openApp(dataDir)
  expect(await get('/api/profile')).toMatchObject({ name: 'Sam' })
  expect(await get('/api/memories')).toMatchObject({ entries: [] })
  expect(await get('/api/milestones/ticks')).toEqual({ listed: [], gone: [] })
})

test('file names are checked', () => {
  write('one', '0001_a.sql', 'SELECT 1;')
  write('one', '0001_b.sql', 'SELECT 1;')
  expect(() => run('one')).toThrow('both use number 0001')
  write('two', '1_a.sql', 'SELECT 1;')
  expect(() => run('two')).toThrow('NNNN_short_name.sql')
})
