import type { DatabaseSync } from 'node:sqlite'
import type { Context } from 'hono'
import { inTransaction } from '../../../server/database.ts'
import type { ScreenServer, ServerContext } from '../../../server/screens.ts'
import { addDays, isDay } from '../../../shared/dates.ts'
import { MAX_NOTE, MAX_PHOTOS_SIZE, MAX_TITLE, PHOTOS_TOO_LARGE, type MemoriesAnswer, type Memory } from './memory.ts'

const FIELDS = ['title', 'happenedOn', 'note', 'milestoneId'] as const
const GONE = 'That memory no longer exists'
const INCOMPLETE = 'The form arrived incomplete. Please try again.'

/** Title, days ago, note, and whether a milestone is linked to it once there is one. */
const EXAMPLES = [
  ['First smile', 110, 'Made-up example: a big smile during the morning nappy change.', false],
  ['First trip to the park', 75, 'Made-up example: slept through nearly all of it.', false],
  ['A proud moment', 40, 'Made-up example: a memory linked to a milestone.', true],
  ['First giggle', 12, 'Made-up example: the dog sneezed, and that was very funny.', false],
] as const

interface Photo {
  type: string
  data: Uint8Array
}

type Sent = Record<(typeof FIELDS)[number], string> & { photos: Photo[]; removed: string[] }

/** The type of a picture by its first bytes, whatever the browser calls it; null if it is none we show. */
function pictureType(data: Uint8Array): string | null {
  const start = Buffer.from(data.subarray(0, 12)).toString('latin1')
  if (start.startsWith('\xff\xd8\xff')) return 'image/jpeg'
  if (start.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png'
  if (start.startsWith('RIFF') && start.endsWith('WEBP')) return 'image/webp'
  return null
}

/** The posted form, tidied, or what is wrong with it. */
async function readForm(c: Context): Promise<Sent | { error: string }> {
  const form = await c.req.formData().catch(() => null)
  const [title, happenedOn, note, milestoneId] = FIELDS.map((key) => form?.get(key))
  // A request without the form's fields must not wipe a saved memory.
  if (
    !form || typeof title !== 'string' || typeof happenedOn !== 'string' ||
    typeof note !== 'string' || typeof milestoneId !== 'string'
  ) {
    return { error: INCOMPLETE }
  }
  const files = form.getAll('photos').filter((file) => typeof file !== 'string')
  if (files.reduce((sum, file) => sum + file.size, 0) > MAX_PHOTOS_SIZE) return { error: PHOTOS_TOO_LARGE }
  const photos: Photo[] = []
  for (const file of files) {
    const data = new Uint8Array(await file.arrayBuffer())
    const type = pictureType(data)
    if (!type) return { error: 'A photo must be a JPEG, PNG or WebP picture.' }
    photos.push({ type, data })
  }
  return {
    title: title.trim(),
    happenedOn: happenedOn.trim(),
    note: note.trim().replaceAll('\r\n', '\n'), // browsers send CRLF
    milestoneId: milestoneId.trim(),
    photos,
    removed: form.getAll('removePhotos').filter((id) => typeof id === 'string'),
  }
}

/** What is wrong with the text fields; empty if nothing is. */
function problems(sent: Sent, { content, today }: ServerContext, before?: Memory): string {
  const errors: string[] = []
  if (!sent.title) errors.push('Give the memory a title.')
  if ([...sent.title].length > MAX_TITLE) errors.push(`Use a title of at most ${MAX_TITLE} characters.`)
  if ([...sent.note].length > MAX_NOTE) errors.push(`Use a note of at most ${MAX_NOTE} characters.`)
  if (!isDay(sent.happenedOn)) errors.push('Enter the date as a real date (YYYY-MM-DD).')
  else if (sent.happenedOn > today()) errors.push('The date of a memory cannot be in the future.')
  const { milestoneId } = sent
  // The one it had may have left the content since.
  const isKnown = !milestoneId || milestoneId === before?.milestoneId || content.milestones.some(({ id }) => id === milestoneId)
  if (!isKnown) errors.push('Choose a milestone from the list.')
  return errors.join(' ')
}

function load(db: DatabaseSync): Memory[] {
  const photos = new Map<number, number[]>()
  for (const row of db.prepare('SELECT id, entry_id FROM memories_photo ORDER BY id').all()) {
    const { id, entry_id } = row as { id: number; entry_id: number }
    photos.set(entry_id, [...(photos.get(entry_id) ?? []), id])
  }
  const rows = db
    .prepare(
      `SELECT id, title, happened_on AS happenedOn, note, milestone_id AS milestoneId
       FROM memories_entry ORDER BY happened_on DESC, id DESC`,
    )
    .all() as unknown as Omit<Memory, 'photos'>[]
  return rows.map((row) => ({ ...row, photos: photos.get(row.id) ?? [] }))
}

function addPhotos(db: DatabaseSync, entryId: number | bigint, photos: Photo[]) {
  const add = db.prepare('INSERT INTO memories_photo (entry_id, type, data) VALUES (?, ?, ?)')
  for (const { type, data } of photos) add.run(entryId, type, data)
}

function insert(db: DatabaseSync, { title, happenedOn, note, milestoneId }: Omit<Sent, 'photos' | 'removed'>) {
  return db
    .prepare('INSERT INTO memories_entry (title, happened_on, note, milestone_id) VALUES (?, ?, ?, ?)')
    .run(title, happenedOn, note, milestoneId || null).lastInsertRowid
}

export default {
  addRoutes(api, context) {
    const { db, today } = context
    const answer = (): MemoriesAnswer => ({ today: today(), entries: load(db) })
    const find = (id: string) => load(db).find((memory) => String(memory.id) === id)

    api.get('/', (c) => c.json(answer()))

    api.post('/', async (c) => {
      const sent = await readForm(c)
      if ('error' in sent) return c.json(sent, 400)
      const error = problems(sent, context)
      if (error) return c.json({ error }, 400)
      inTransaction(db, () => addPhotos(db, insert(db, sent), sent.photos))
      return c.json(answer())
    })

    api.put('/:id', async (c) => {
      const sent = await readForm(c)
      const before = find(c.req.param('id'))
      if (!before) return c.json({ error: GONE }, 404)
      if ('error' in sent) return c.json(sent, 400)
      const error = problems(sent, context, before)
      if (error) return c.json({ error }, 400)
      inTransaction(db, () => {
        db.prepare('UPDATE memories_entry SET title = ?, happened_on = ?, note = ?, milestone_id = ? WHERE id = ?').run(
          sent.title,
          sent.happenedOn,
          sent.note,
          sent.milestoneId || null,
          before.id,
        )
        const remove = db.prepare('DELETE FROM memories_photo WHERE id = ? AND entry_id = ?')
        for (const id of sent.removed) remove.run(id, before.id)
        addPhotos(db, before.id, sent.photos)
      })
      return c.json(answer())
    })

    // The page asks first; its photos go with it (migrations/0002_photo.sql).
    api.delete('/:id', (c) => {
      const memory = find(c.req.param('id'))
      if (!memory) return c.json({ error: GONE }, 404)
      db.prepare('DELETE FROM memories_entry WHERE id = ?').run(memory.id)
      return c.json(answer())
    })

    api.get('/photos/:id', (c) => {
      const photo = db.prepare('SELECT type, data FROM memories_photo WHERE id = ?').get(c.req.param('id')) as
        | { type: string; data: Uint8Array<ArrayBuffer> }
        | undefined
      return photo ? c.body(photo.data, 200, { 'Content-Type': photo.type }) : c.notFound()
    })
  },

  addExamples({ db, today }) {
    if (load(db).length) return
    for (const [title, ago, note] of EXAMPLES) {
      insert(db, { title, happenedOn: addDays(today(), -ago), note, milestoneId: '' })
    }
  },

  // Only to a memory that is still as it was made up.
  addMilestoneExamples({ db }, [first]) {
    const link = db.prepare(
      'UPDATE memories_entry SET milestone_id = ? WHERE title = ? AND note = ? AND milestone_id IS NULL',
    )
    for (const [title, , note, isLinked] of EXAMPLES) if (isLinked) link.run(first!.id, title, note)
  },
} satisfies ScreenServer
