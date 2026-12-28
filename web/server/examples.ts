import { addDays, addMonths } from '../shared/dates.ts'
import { CORE_FEATURE, inTransaction } from './database.ts'
import { hasProfile, loadProfile, saveProfile } from './profile.ts'
import type { Screen, ServerContext } from './screens.ts'

export const EXAMPLE_NAME = 'Robin (example)'
export const EXAMPLE_MONTHS = 6

/**
 * Fills a preview's database with a made-up baby and what each screen adds to it. Each part is added
 * once, and noted, so a restart leaves alone what was changed or deleted since, and a screen that is
 * new in the app still gets its part.
 */
export function addExamples(context: ServerContext, screens: Screen[]) {
  const { db, today } = context
  db.exec('CREATE TABLE IF NOT EXISTS preview_examples (feature TEXT NOT NULL PRIMARY KEY)')
  const once = (feature: string, add: () => void) =>
    inTransaction(db, () => {
      if (db.prepare('SELECT 1 FROM preview_examples WHERE feature = ?').get(feature)) return
      add()
      db.prepare('INSERT INTO preview_examples (feature) VALUES (?)').run(feature)
    })

  once(CORE_FEATURE, () => {
    // Any saved profile counts, also one whose fields were all cleared.
    if (hasProfile(db)) return
    const birthDate = addDays(addMonths(today(), -EXAMPLE_MONTHS), -10)
    saveProfile(db, { name: EXAMPLE_NAME, birthDate, dueDate: null })
  })
  for (const { name, server } of screens) {
    if (server.addExamples) once(name, () => server.addExamples?.({ ...context, profile: loadProfile(db) }))
  }
}
