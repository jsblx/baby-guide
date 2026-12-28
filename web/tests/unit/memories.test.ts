import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { MAX_PHOTOS_SIZE, photoAddress, type MemoriesAnswer } from '../../app/screens/memories/memory.ts'
import { addExamples } from '../../server/examples.ts'
import { addDays } from '../../shared/dates.ts'
import { openApp, TODAY } from './test-app.ts'
import { tempFolder } from './temp-folder.ts'

const MOVEMENT = 'sample-milestone-movement'
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 4, 5])
const WEBP = new TextEncoder().encode('RIFF0000WEBPVP8 ')
const FIRST = { title: 'First roll', happenedOn: '2026-03-10', note: '', milestoneId: '' }

function sampleFolder() {
  const dataDir = path.join(tempFolder(), 'data')
  mkdirSync(path.join(dataDir, 'content'), { recursive: true })
  const sample = readFileSync(path.resolve(import.meta.dirname, '../samples/sample.json'))
  writeFileSync(path.join(dataDir, 'content/sample.json'), sample)
  return dataDir
}

interface Extra {
  photos?: Uint8Array<ArrayBuffer>[]
  removePhotos?: number[]
}

async function openMemories(dataDir = sampleFolder()) {
  const opened = await openApp(dataDir)
  const send = async (method: string, address: string, body?: FormData) =>
    opened.app.request(`http://localhost/api/memories${address}`, { method, headers: { Host: 'localhost' }, body })
  const form = (fields: object, { photos = [], removePhotos = [] }: Extra = {}) => {
    const body = new FormData()
    for (const [name, value] of Object.entries(fields)) body.append(name, String(value))
    for (const photo of photos) body.append('photos', new File([photo], 'photo.jpg', { type: 'image/jpeg' }))
    for (const id of removePhotos) body.append('removePhotos', String(id))
    return body
  }
  const add = async (fields: object = {}, extra?: Extra) => {
    const answer = await send('POST', '', form({ ...FIRST, ...fields }, extra))
    expect(answer.status).toBe(200)
    return ((await answer.json()) as MemoriesAnswer).entries
  }
  const list = async () => (await opened.get<MemoriesAnswer>('/api/memories')).entries
  const photoCount = () => opened.context.db.prepare('SELECT count(*) AS n FROM memories_photo').get()!.n
  return { ...opened, send, form, add, list, photoCount }
}

test('an added memory is kept after a restart, with its photos', async () => {
  const dataDir = sampleFolder()
  const first = await openMemories(dataDir)
  expect(await first.get('/api/memories')).toEqual({ today: TODAY, entries: [] })
  await first.add({ title: ' First roll ', note: 'On the mat.\r\nTwice!', milestoneId: MOVEMENT }, { photos: [JPEG, PNG, WEBP] })
  first.context.db.close()

  const { list, ask } = await openMemories(dataDir)
  expect(await list()).toEqual([
    { id: 1, title: 'First roll', happenedOn: '2026-03-10', note: 'On the mat.\nTwice!', milestoneId: MOVEMENT, photos: [1, 2, 3] },
  ])
  // Each with the type it really has, not the one the browser claimed.
  for (const [id, type, bytes] of [[1, 'image/jpeg', JPEG], [2, 'image/png', PNG], [3, 'image/webp', WEBP]] as const) {
    const photo = await ask('GET', photoAddress(id))
    expect([photo.status, photo.headers.get('Content-Type')]).toEqual([200, type])
    expect(new Uint8Array(await photo.arrayBuffer())).toEqual(bytes)
  }
  expect((await ask('GET', photoAddress(4))).status).toBe(404)
})

test('newest first by date, then by entry', async () => {
  const { add, list } = await openMemories()
  await add({ title: 'Middle', happenedOn: '2026-02-01' })
  await add({ title: 'Newest', happenedOn: '2026-03-01' })
  await add({ title: 'Oldest', happenedOn: '2025-12-31' })
  await add({ title: 'Middle, added later', happenedOn: '2026-02-01' })
  expect((await list()).map(({ title }) => title)).toEqual(['Newest', 'Middle, added later', 'Middle', 'Oldest'])
})

test('an edit changes only that memory, and only the photos it names', async () => {
  const { add, list, send, form, photoCount } = await openMemories()
  await add({ title: 'One', milestoneId: MOVEMENT }, { photos: [JPEG, PNG] })
  await add({ title: 'Two' }, { photos: [JPEG] })
  const changed = { title: 'Changed', happenedOn: '2026-03-11', note: 'New note', milestoneId: '' }
  // Photo 3 is of the other memory.
  const answer = await send('PUT', '/1', form(changed, { photos: [WEBP], removePhotos: [1, 3] }))
  expect(answer.status).toBe(200)
  expect(await list()).toEqual([
    { id: 1, ...changed, milestoneId: null, photos: [2, 4] },
    { ...FIRST, id: 2, title: 'Two', milestoneId: null, photos: [3] },
  ])
  expect(photoCount()).toBe(3)
})

test('a deleted memory takes its photos along, and no id is used again', async () => {
  const { add, list, send, ask, photoCount } = await openMemories()
  await add({ title: 'One' }, { photos: [JPEG] })
  await add({ title: 'Two' }, { photos: [JPEG, PNG] })
  expect((await send('DELETE', '/2')).status).toBe(200)
  expect(photoCount()).toBe(1)
  expect((await ask('GET', photoAddress(2))).status).toBe(404)
  await add({ title: 'Three' }, { photos: [PNG] })
  expect((await send('DELETE', '/2')).status).toBe(404)
  expect((await list()).map(({ id, title, photos }) => [id, title, photos])).toEqual([[3, 'Three', [4]], [1, 'One', [1]]])
})

describe('refused', () => {
  test('bad input, and nothing is changed', async () => {
    const { add, list, send, form, photoCount } = await openMemories()
    const before = await add({ title: 'Kept', note: 'Kept note' }, { photos: [JPEG] })
    const text = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')
    const cases: [object, string, Extra?][] = [
      [{ ...FIRST, title: '  ' }, 'Give the memory a title.'],
      [{ ...FIRST, title: 'x'.repeat(121) }, 'at most 120'],
      [{ ...FIRST, note: 'x'.repeat(5001) }, 'at most 5000'],
      [{ ...FIRST, happenedOn: '' }, 'real date'],
      [{ ...FIRST, happenedOn: '2026-02-30' }, 'real date'],
      [{ ...FIRST, happenedOn: '20260301' }, 'real date'],
      [{ ...FIRST, happenedOn: addDays(TODAY, 1) }, 'cannot be in the future'],
      [{ ...FIRST, milestoneId: 'no-such-milestone' }, 'Choose a milestone'],
      [{ title: 'Only a title' }, 'incomplete'],
      [{}, 'incomplete'],
      [FIRST, 'JPEG, PNG or WebP', { photos: [PNG, text], removePhotos: [1] }],
      [FIRST, 'JPEG, PNG or WebP', { photos: [new Uint8Array()] }],
      [FIRST, 'MB together', { photos: [JPEG, new Uint8Array(MAX_PHOTOS_SIZE)] }],
    ]
    for (const [fields, message, extra] of cases) {
      for (const [method, address] of [['POST', ''], ['PUT', '/1']] as const) {
        const answer = await send(method, address, form(fields, extra))
        expect(answer.status, message).toBe(400)
        expect(((await answer.json()) as { error: string }).error).toContain(message)
      }
    }
    expect((await send('POST', '')).status).toBe(400)
    expect(await list()).toEqual(before)
    expect(photoCount()).toBe(1)
  })

  test('memories that do not exist', async () => {
    const { send, form } = await openMemories()
    for (const id of ['9', 'x']) {
      expect((await send('PUT', `/${id}`, form(FIRST))).status).toBe(404)
      expect((await send('DELETE', `/${id}`)).status).toBe(404)
    }
  })
})

test('as many photos as the form lets through fit in one request', async () => {
  const { add } = await openMemories()
  const large = new Uint8Array(MAX_PHOTOS_SIZE)
  large.set(JPEG)
  expect((await add({ note: 'x'.repeat(5000) }, { photos: [large] }))[0]!.photos).toEqual([1])
})

test('a milestone that left the content keeps its link', async () => {
  const { add, list, send, form, context } = await openMemories()
  await add({ milestoneId: MOVEMENT })
  context.content.milestones.length = 0
  expect((await send('PUT', '/1', form({ ...FIRST, title: 'Renamed', milestoneId: MOVEMENT }))).status).toBe(200)
  expect(await list()).toMatchObject([{ title: 'Renamed', milestoneId: MOVEMENT }])
})

test('the preview gets made-up memories, but not next to ones that are there', async () => {
  const { context, screens, list } = await openMemories()
  addExamples(context, screens)
  const entries = await list()
  expect(entries.map(({ note }) => note.startsWith('Made-up example: '))).toEqual([true, true, true, true])
  expect(entries.map(({ milestoneId }) => milestoneId)).toEqual([null, MOVEMENT, null, null])

  const older = await openMemories()
  await older.add()
  addExamples(older.context, older.screens)
  expect(await older.list()).toHaveLength(1)
})
