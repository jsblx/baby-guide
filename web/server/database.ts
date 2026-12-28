import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/**
 * The local SQLite database and its numbered migrations.
 *
 * The file and its bookkeeping are those of the earlier Python app, so this app opens a data folder of
 * that app as it is. Each feature has its own migration folder and its own numbering:
 *
 *     server/migrations/0001_name.sql               feature "core"
 *     app/screens/<screen>/migrations/0001_name.sql feature "<screen>"
 *
 * Rules for a migration:
 *
 * - Name it NNNN_short_name.sql. Never edit or renumber one that has shipped; add the next number.
 * - A screen that the Python app had too starts with copies of that app's files, under the same
 *   names. Only then do its tables fit a data folder of that app. A test checks this.
 * - Prefix a screen's table names with the screen's name (memories_entry). A screen may refer to core
 *   tables, not to another screen's, because only "core" is guaranteed to have run first.
 * - Do not write BEGIN or COMMIT: each file already runs in one transaction.
 */

export const CORE_FEATURE = 'core'
export const coreMigrations = path.join(import.meta.dirname, 'migrations')

export interface Feature {
  name: string
  /** Its migrations; the folder need not exist. */
  migrations: string
}

export class MigrationError extends Error {}

export function openDatabase(file: string): DatabaseSync {
  // Another program may be using the same file, so wait for it rather than fail.
  return new DatabaseSync(file, { timeout: 10_000, enableForeignKeyConstraints: true })
}

/** Does all of the work, or none of it if it throws. */
export function inTransaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
}

function findMigrations(folder: string): { number: number; file: string }[] {
  if (!existsSync(folder)) return []
  const found = new Map<number, string>()
  for (const name of readdirSync(folder).filter((name) => name.endsWith('.sql')).sort()) {
    const match = /^(\d{4})_[a-z0-9_]+\.sql$/.exec(name)
    if (!match) throw new MigrationError(`${path.join(folder, name)}: name it NNNN_short_name.sql`)
    const number = Number(match[1])
    const other = found.get(number)
    if (other) throw new MigrationError(`${path.join(folder, name)} and ${other} both use number ${match[1]}`)
    found.set(number, name)
  }
  return [...found].map(([number, name]) => ({ number, file: path.join(folder, name) }))
}

/**
 * Applies every migration not yet applied, in the order of `features`. One that fails leaves the
 * database as it was before that file. Returns what was applied now, like "core 1".
 */
export function migrate(db: DatabaseSync, features: Feature[]): string[] {
  const plan = features.map(({ name, migrations }) => ({ name, files: findMigrations(migrations) }))
  const applied: string[] = []
  // Off while migrating, so that a table can be rebuilt without deleting what refers to it.
  // References are checked before each commit instead.
  db.exec('PRAGMA foreign_keys = OFF')
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
      feature TEXT NOT NULL,
      number INTEGER NOT NULL,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (feature, number))`)
    for (const { name, files } of plan) {
      for (const { number, file } of files) {
        if (apply(db, name, number, file)) applied.push(`${name} ${number}`)
      }
    }
  } finally {
    db.exec('PRAGMA foreign_keys = ON')
  }
  return applied
}

function apply(db: DatabaseSync, feature: string, number: number, file: string): boolean {
  try {
    return inTransaction(db, () => {
      if (db.prepare('SELECT 1 FROM schema_migrations WHERE feature = ? AND number = ?').get(feature, number)) {
        return false
      }
      db.exec(readFileSync(file, 'utf8'))
      if (db.prepare('PRAGMA foreign_key_check').get()) {
        throw new Error('it leaves broken references between tables')
      }
      db.prepare('INSERT INTO schema_migrations (feature, number, name) VALUES (?, ?, ?)').run(
        feature,
        number,
        path.basename(file),
      )
      return true
    })
  } catch (error) {
    throw new MigrationError(`${file}: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
  }
}
