import type { DatabaseSync } from 'node:sqlite'
import { inTransaction } from '../../../server/database.ts'
import { EXAMPLE_MONTHS } from '../../../server/examples.ts'
import type { ScreenServer } from '../../../server/screens.ts'
import type { Milestone, Source } from '../../../shared/content.ts'
import { addDays } from '../../../shared/dates.ts'
import type { Ticks } from '../../../shared/milestones.ts'

/** The ticks, in the table that the Python app uses too. */

const MAX_EXAMPLES = 3

interface Row {
  milestone_id: string
  ticked_on: string
  title: string | null
  source: string | null
}

/** A source as text, to stay with a tick after its milestone is gone. The Python app reads it too. */
function keepSource({ name, url, fetched, attribution = '', licence = '', licenceUrl = '', note = '' }: Source) {
  return JSON.stringify({ name, url, fetched, attribution, licence, licence_url: licenceUrl, note })
}

/** With its fields as in the content, so that the same source is listed once on a page. */
function keptSource(text: string | null): Source | null {
  if (!text) return null
  const { name, url, fetched, attribution, licence, licence_url: licenceUrl, note } = JSON.parse(text) as Record<string, string>
  return {
    name: name!,
    url: url!,
    fetched: fetched!,
    ...(attribution && { attribution }),
    ...(licence && { licence }),
    ...(licenceUrl && { licenceUrl }),
    ...(note && { note }),
  }
}

/** A tick from before titles or sources were kept takes them from the content, while it still can. */
function fillIn(db: DatabaseSync, milestones: Map<string, Milestone>) {
  const bare = db.prepare('SELECT milestone_id FROM milestones_tick WHERE title IS NULL OR source IS NULL').all() as unknown as Row[]
  const known = bare.flatMap(({ milestone_id }) => milestones.get(milestone_id) ?? [])
  if (!known.length) return
  const update = db.prepare(
    'UPDATE milestones_tick SET title = coalesce(title, ?), source = coalesce(source, ?) WHERE milestone_id = ?',
  )
  inTransaction(db, () => {
    for (const { id, title, source } of known) update.run(title, keepSource(source), id)
  })
}

function readTicks(db: DatabaseSync, milestones: Map<string, Milestone>): Ticks {
  fillIn(db, milestones)
  const rows = db.prepare('SELECT * FROM milestones_tick ORDER BY ticked_on, title').all() as unknown as Row[]
  const ticks: Ticks = { listed: [], gone: [] }
  for (const { milestone_id: id, ticked_on: tickedOn, title, source } of rows) {
    if (milestones.has(id)) ticks.listed.push({ id, tickedOn })
    else ticks.gone.push({ id, tickedOn, title, source: keptSource(source) })
  }
  return ticks
}

// Ticking twice (a double tap, an old page) keeps the first date.
const addTick = (db: DatabaseSync, { id, title, source }: Milestone, day: string) =>
  db
    .prepare(
      `INSERT INTO milestones_tick (milestone_id, ticked_on, title, source) VALUES (?, ?, ?, ?)
       ON CONFLICT (milestone_id) DO NOTHING`,
    )
    .run(id, day, title, keepSource(source))

const removeTick = (db: DatabaseSync, { id }: Milestone) =>
  db.prepare('DELETE FROM milestones_tick WHERE milestone_id = ?').run(id)

export default {
  addRoutes(api, { db, content, today }) {
    const milestones = new Map(content.milestones.map((item) => [item.id, item]))

    api.get('/ticks', (c) => c.json(readTicks(db, milestones)))

    // Both take {id} and answer with all ticks. In the body, because an id may hold any text.
    for (const [path, change] of [['/tick', addTick], ['/untick', removeTick]] as const) {
      api.post(path, async (c) => {
        const sent = (await c.req.json().catch(() => null)) as { id?: unknown } | null
        const item = milestones.get(sent?.id as string)
        if (!item) return c.json({ error: 'That milestone is not in the list. Please reload the page.' }, 404)
        change(db, item, today())
        return c.json(readTicks(db, milestones))
      })
    }
  },

  addExamples({ db, content, today }) {
    if (db.prepare('SELECT 1 FROM milestones_tick').get()) return
    content.milestones
      .filter(({ age }) => age.start <= EXAMPLE_MONTHS)
      .slice(0, MAX_EXAMPLES)
      .forEach((item, index) => addTick(db, item, addDays(today(), 15 * index - 40)))
  },
} satisfies ScreenServer
