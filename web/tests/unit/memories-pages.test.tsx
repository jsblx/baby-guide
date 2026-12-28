// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createClient } from '../../app/data/client.ts'
import DeleteMemory from '../../app/screens/memories/page.$id.delete.tsx'
import EditMemory from '../../app/screens/memories/page.$id.edit.tsx'
import NewMemory from '../../app/screens/memories/page.new.tsx'
import Memories from '../../app/screens/memories/page.tsx'
import { MAX_PHOTOS_SIZE, type Memory } from '../../app/screens/memories/memory.ts'
import type { Content, Milestone } from '../../shared/content.ts'

const TODAY = '2026-12-28'
const links = (JSON.parse(readFileSync(path.resolve(import.meta.dirname, '../../content/links.json'), 'utf8')) as Content).links
const milestone: Milestone = {
  id: 'm1',
  title: 'A made-up milestone',
  area: 'movement',
  age: { start: 0, end: 3 },
  description: '',
  sample: true,
  source: { name: 'A source', url: 'https://example.org/page', fetched: '2025-03-14' },
}
const memory = (id: number, more: Partial<Memory> = {}): Memory => ({
  id, title: `Memory ${id}`, happenedOn: '2026-03-10', note: '', milestoneId: null, photos: [], ...more,
})

let entries: Memory[]
let milestones: Milestone[]
let birthDate: string | null
let refuse: string | null
let changes: { method: string; url: string; form: FormData | undefined }[]

beforeEach(() => {
  entries = []
  milestones = [milestone]
  birthDate = null
  refuse = null
  changes = []
  vi.stubGlobal('fetch', (url: string, { method, body }: RequestInit) => {
    if (url === '/api/profile') return Promise.resolve(Response.json({ name: '', birthDate, dueDate: '2026-03-01', age: null }))
    if (url === '/api/content') return Promise.resolve(Response.json({ milestones, activities: [], notes: [], links }))
    if (method !== 'GET') {
      changes.push({ method: method!, url, form: body as FormData | undefined })
      if (refuse) return Promise.resolve(Response.json({ error: refuse }, { status: 400 }))
      if (method === 'DELETE') entries = entries.filter(({ id }) => url !== `/api/memories/${id}`)
    }
    return Promise.resolve(Response.json({ today: TODAY, entries }))
  })
  // jsdom has no addresses for files.
  let count = 0
  URL.createObjectURL = () => `blob:${++count}`
  URL.revokeObjectURL = () => undefined
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function open(address: string) {
  const router = createMemoryRouter(
    [
      { path: '/memories', element: <Memories /> },
      { path: '/memories/new', element: <NewMemory /> },
      { path: '/memories/:id/edit', element: <EditMemory /> },
      { path: '/memories/:id/delete', element: <DeleteMemory /> },
    ],
    { initialEntries: [address] },
  )
  render(<QueryClientProvider client={createClient()}><RouterProvider router={router} /></QueryClientProvider>)
  return router
}

const field = (label: RegExp) => screen.findByLabelText<HTMLInputElement>(label)
const button = (name: string) => screen.getByRole('button', { name })
const file = (name: string, size = 3) => {
  const made = new File(['abc'], name, { type: 'image/jpeg' })
  Object.defineProperty(made, 'size', { value: size })
  return made
}

test('an empty screen invites a first memory', async () => {
  milestones = []
  open('/memories')
  expect(await screen.findByText(/No memories yet/)).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Add a memory' }).getAttribute('href')).toBe('/memories/new')
  expect(screen.getByText(/Nothing has been fetched from a health source yet/)).toBeTruthy()
  expect(screen.getByRole('heading', { name: 'Other sources, as links only' })).toBeTruthy()
  expect(screen.getByRole('link', { name: `${links[0]!.name}: ${links[0]!.title}` }).getAttribute('href')).toBe(links[0]!.url)
  expect(screen.queryByText(/Add a birth date/)).toBeNull()
})

test('a memory is shown with its date, note, photos, milestone and source', async () => {
  entries = [memory(7, { title: '<b>Roll</b>', note: 'On the mat.\nTwice!', milestoneId: 'm1', photos: [4, 5] })]
  open('/memories?done=saved')
  expect(await screen.findByRole('heading', { name: '<b>Roll</b>' })).toBeTruthy()
  expect(screen.getByRole('status').textContent).toBe('Saved.')
  expect(screen.getByText('10 March 2026')).toBeTruthy()
  expect(screen.getByText(/On the mat\./).textContent).toBe('On the mat.\nTwice!')
  expect(screen.getAllByRole('img').map((image) => [image.getAttribute('src'), image.getAttribute('alt')])).toEqual([
    ['/api/memories/photos/4', 'Photo 1 of 2: <b>Roll</b>'],
    ['/api/memories/photos/5', 'Photo 2 of 2: <b>Roll</b>'],
  ])
  expect(screen.getByRole('link', { name: milestone.title }).getAttribute('href')).toBe('/milestones')
  expect(screen.getByText('Sample, not medical information')).toBeTruthy()
  // By the memory, and in the list at the end.
  expect(screen.getAllByRole('link', { name: 'A source' })).toHaveLength(2)
  expect(screen.getByRole('link', { name: 'Edit <b>Roll</b>' }).getAttribute('href')).toBe('/memories/7/edit')
  expect(screen.getByRole('link', { name: 'Delete <b>Roll</b>' }).getAttribute('href')).toBe('/memories/7/delete')
  expect(screen.queryByText(/Nothing has been fetched/)).toBeNull()
})

test('each memory has the age on its day, and without a birth date none is claimed', async () => {
  entries = ['2026-05-02', '2026-02-10', '2026-01-31', '2026-01-30'].map((happenedOn, id) => memory(id, { happenedOn }))
  const texts = ['3 months, 2 days old', '1 week, 3 days old', 'Day of birth', 'Before birth']
  open('/memories')
  expect(await screen.findByText(/Add a birth date in/)).toBeTruthy()
  for (const text of texts) expect(screen.queryByText(text)).toBeNull()
  cleanup()
  birthDate = '2026-01-31'
  open('/memories')
  const articles = await screen.findAllByRole('article')
  articles.forEach((article, index) => expect(article.textContent).toContain(texts[index]))
  expect(screen.queryByText(/Add a birth date in/)).toBeNull()
})

test('a new memory is sent with its photos', async () => {
  const router = open('/memories/new')
  const date = await field(/^Date/)
  expect([date.value, date.max]).toEqual([TODAY, TODAY])
  fireEvent.change(await field(/^Title/), { target: { value: 'First roll' } })
  fireEvent.change(await field(/^Milestone/), { target: { value: 'm1' } })
  expect(screen.getByRole('option', { name: 'A made-up milestone (sample)' })).toBeTruthy()
  // Chosen in two goes, and one taken out again.
  fireEvent.change(await field(/^Add photos/), { target: { files: [file('a.jpg'), file('b.jpg')] } })
  fireEvent.change(await field(/^Add photos/), { target: { files: [file('c.jpg')] } })
  expect(screen.getAllByRole('img')).toHaveLength(3)
  fireEvent.click(button('Remove new photo 2'))
  fireEvent.click(button('Save'))
  await waitFor(() => expect(router.state.location.search).toBe('?done=saved'))
  expect(changes).toHaveLength(1)
  const { method, url, form } = changes[0]!
  expect([method, url]).toEqual(['POST', '/api/memories'])
  expect(['title', 'happenedOn', 'note', 'milestoneId'].map((name) => form!.get(name))).toEqual(['First roll', TODAY, '', 'm1'])
  expect(form!.getAll('photos').map((photo) => (photo as File).name)).toEqual(['a.jpg', 'c.jpg'])
})

test('a refused form says why and keeps what was typed', async () => {
  refuse = 'Not like this.'
  const router = open('/memories/new')
  fireEvent.change(await field(/^Title/), { target: { value: 'Typed' } })
  fireEvent.change(await field(/^Note/), { target: { value: 'Long story' } })
  fireEvent.change(await field(/^Date/), { target: { value: '2026-03-10' } })
  fireEvent.change(await field(/^Milestone/), { target: { value: 'm1' } })
  fireEvent.change(await field(/^Add photos/), { target: { files: [file('a.jpg')] } })
  fireEvent.change(await field(/^Add photos/), { target: { files: [file('large.jpg', MAX_PHOTOS_SIZE)] } })
  expect(screen.getByRole('alert').textContent).toContain('MB together')
  fireEvent.change(await field(/^Add photos/), { target: { files: [file('b.jpg')] } })
  expect(screen.queryByRole('alert')).toBeNull()
  fireEvent.click(button('Save'))
  expect((await screen.findByRole('alert')).textContent).toBe('Not like this.')
  expect([(await field(/^Title/)).value, (await field(/^Note/)).value]).toEqual(['Typed', 'Long story'])
  expect([(await field(/^Date/)).value, (await field(/^Milestone/)).value]).toEqual(['2026-03-10', 'm1'])
  expect(screen.getAllByRole('img')).toHaveLength(2)
  expect(router.state.location.pathname).toBe('/memories/new')
})

test('an edit starts from what is saved, and says before it deletes a photo', async () => {
  entries = [memory(1, { note: 'Kept note', milestoneId: 'gone', photos: [4, 5] })]
  open('/memories/1/edit')
  expect((await field(/^Title/)).value).toBe('Memory 1')
  expect((await field(/^Milestone/)).value).toBe('gone')
  expect(screen.getByRole('option', { name: 'Linked milestone (no longer listed)' })).toBeTruthy()
  fireEvent.click(button('Remove saved photo 1'))
  fireEvent.click(button('Remove saved photo 2'))
  expect(button('Save and delete 2 photos')).toBeTruthy()
  fireEvent.click(button('Keep saved photo 1'))
  expect(changes).toEqual([])
  fireEvent.click(button('Save and delete 1 photo'))
  await waitFor(() => expect(changes).toHaveLength(1))
  const { method, url, form } = changes[0]!
  expect([method, url]).toEqual(['PUT', '/api/memories/1'])
  expect(form!.getAll('removePhotos')).toEqual(['5'])
  expect([form!.get('note'), form!.get('milestoneId')]).toEqual(['Kept note', 'gone'])
  expect(form!.get('happenedOn')).toBe('2026-03-10')
})

test('deleting asks first', async () => {
  entries = [memory(1), memory(2, { photos: [4, 5] })]
  const router = open('/memories')
  fireEvent.click(await screen.findByRole('link', { name: 'Delete Memory 2' }))
  expect(await screen.findByRole('heading', { name: 'Delete this memory?' })).toBeTruthy()
  expect(screen.getByText('Memory 2')).toBeTruthy()
  expect(screen.getByText('Its 2 photos are deleted too. This cannot be undone.')).toBeTruthy()
  fireEvent.click(screen.getByRole('link', { name: 'Keep it' }))
  expect(await screen.findByRole('heading', { name: 'Memory 2' })).toBeTruthy()
  expect(changes).toEqual([])

  await router.navigate('/memories/2/delete')
  fireEvent.click(await screen.findByRole('button', { name: 'Delete memory' }))
  expect((await screen.findByRole('status')).textContent).toBe('Memory deleted.')
  expect(changes.map(({ method, url }) => [method, url])).toEqual([['DELETE', '/api/memories/2']])
  expect(screen.getByRole('heading', { name: 'Memory 1' })).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'Memory 2' })).toBeNull()
})

// tests/test_memories.py: test_text_is_escaped_everywhere
test('text is never markup, also where a memory is changed or deleted', async () => {
  entries = [memory(1, { title: '<b>Title</b>', note: '</textarea><i>' })]
  open('/memories/1/edit')
  expect([(await field(/^Title/)).value, (await field(/^Note/)).value]).toEqual(['<b>Title</b>', '</textarea><i>'])
  expect(document.querySelector('b, i')).toBeNull()
  cleanup()
  open('/memories/1/delete')
  expect(await screen.findByText('<b>Title</b>')).toBeTruthy()
  expect(document.querySelector('b, i')).toBeNull()
})

test.each(['edit', 'delete'])('a memory that is not there cannot be opened to %s', async (what) => {
  open(`/memories/9/${what}`)
  expect(await screen.findByText('That memory no longer exists.')).toBeTruthy()
})
