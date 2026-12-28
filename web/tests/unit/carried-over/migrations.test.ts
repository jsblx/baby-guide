import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, onTestFinished, test } from 'vitest'
import { migrate, MigrationError, openDatabase } from '../../../server/database.ts'
import { tempFolder } from '../temp-folder.ts'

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
const runMigrations = (...features: string[]) =>
  migrate(db, features.map((name) => ({ name, migrations: path.join(root, name) })))
const query = (sql: string) => db.prepare(sql).all().map((row) => Object.values(row))

/** The MigrationError that this ends with. */
function refused(...features: string[]): string {
  try {
    runMigrations(...features)
  } catch (error) {
    expect(error).toBeInstanceOf(MigrationError)
    return (error as MigrationError).message
  }
  throw new Error('It was applied.')
}

describe('MigrationTest', () => {
  test('test_each_feature_numbers_its_own_and_upgrades_once', () => {
    write('one', '0001_a.sql', "CREATE TABLE one_a (x); INSERT INTO one_a VALUES (';');")
    write('two', '0001_a.sql', 'CREATE TABLE two_a (x);')
    expect(runMigrations('one', 'two')).toEqual(['one 1', 'two 1'])
    expect(runMigrations('one', 'two')).toEqual([])
    write('one', '0002_b.sql', 'ALTER TABLE one_a ADD COLUMN y; -- comment at the end')
    expect(runMigrations('one', 'two')).toEqual(['one 2'])
    expect(query('SELECT x, y FROM one_a')).toEqual([[';', null]])
  })

  test('test_a_failing_migration_changes_nothing', () => {
    write('one', '0001_a.sql', 'CREATE TABLE one_a (x); CREATE TABLE oops (;')
    refused('one')
    expect(query("SELECT name FROM sqlite_master WHERE name = 'one_a'")).toEqual([])
    expect(query('SELECT * FROM schema_migrations')).toEqual([])
  })

  test('test_broken_references_are_refused', () => {
    write(
      'one',
      '0001_a.sql',
      'CREATE TABLE p (id INTEGER PRIMARY KEY);' +
        'CREATE TABLE c (p REFERENCES p(id));' +
        'INSERT INTO c VALUES (9);',
    )
    expect(refused('one')).toMatch(/broken references/)
  })

  test('test_two_files_with_one_number_are_refused', () => {
    write('one', '0001_a.sql', 'SELECT 1;')
    write('one', '0001_b.sql', 'SELECT 1;')
    expect(refused('one')).toMatch(/both use number 0001/)
  })
})
