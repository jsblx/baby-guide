// @vitest-environment jsdom
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, test } from 'vitest'
import type { MemoriesAnswer } from '../../../app/screens/memories/memory.ts'
import styles from '../../../app/screens/memories/page.module.css'
import { CORE_FEATURE, coreMigrations, migrate, openDatabase } from '../../../server/database.ts'
import { addDays } from '../../../shared/dates.ts'
import { openApp, TODAY } from '../test-app.ts'
import { tempFolder } from '../temp-folder.ts'
import { hrefs, openCase, type Case } from './support.tsx'

let app: Case

const FIRST = { title: 'First roll', happenedOn: '2026-03-10', note: '', milestoneId: '' }
const MOVEMENT = 'sample-milestone-movement'
const LANGUAGE = 'sample-milestone-language'

const post = (fields: object) => app.sendForm('POST', '/api/memories', fields)
const edit = (id: number | string, fields: object) => app.sendForm('PUT', `/api/memories/${id}`, fields)
const add = async (fields: object = {}) => {
  expect((await post({ ...FIRST, ...fields })).status).toBe(200)
}
const rows = () =>
  app.now().context.db.prepare('SELECT id, title, happened_on, note, milestone_id FROM memories_entry ORDER BY id').all().map((row) => Object.values(row))
const field = (label: RegExp) => screen.getByLabelText<HTMLInputElement>(label)

describe('MemoriesTest', () => {
  beforeEach(async () => {
    app = await openCase()
    await app.use('samples')
  })

  /** The age beside each memory. */
  const ages = async () =>
    [...(await app.page('/memories')).body.querySelectorAll('article')].flatMap((entry) =>
      [...entry.getElementsByClassName(styles.age!)].map(({ textContent }) => textContent),
    )

  test('test_empty_screen_invites_a_first_memory', async () => {
    const page = await app.page('/memories')
    expect(page.text).toContain('No memories yet')
    expect(hrefs(page.body)).toContain('/memories/new')
    await app.page('/memories/new')
    expect(field(/^Date/).value).toBe(TODAY)
  })

  test('test_an_added_memory_is_kept_after_a_restart', async () => {
    await add({ note: 'On the mat.\r\nTwice!', milestoneId: MOVEMENT })
    await app.restart()
    expect(rows()).toEqual([[1, 'First roll', '2026-03-10', 'On the mat.\nTwice!', MOVEMENT]])
    const page = await app.page('/memories')
    for (const part of [
      'First roll', '10 March 2026', 'On the mat.\nTwice!', 'Sample placeholder: a movement milestone', 'Sample, not medical information',
    ]) {
      expect(page.text).toContain(part)
    }
  })

  test('test_newest_first_by_date_then_by_entry', async () => {
    await add({ title: 'Middle', happenedOn: '2026-02-01' })
    await add({ title: 'Newest', happenedOn: '2026-03-01' })
    await add({ title: 'Oldest', happenedOn: '2025-12-31' })
    await add({ title: 'Middle, added later', happenedOn: '2026-02-01' })
    const { body } = await app.page('/memories')
    expect([...body.querySelectorAll('article h2')].map(({ textContent }) => textContent)).toEqual([
      'Newest', 'Middle, added later', 'Middle', 'Oldest',
    ])
  })

  test('test_shows_the_age_on_the_day_of_the_memory', async () => {
    await app.settings({ birthDate: '2026-01-31' })
    for (const happenedOn of ['2026-01-30', '2026-01-31', '2026-02-10', '2026-05-02']) await add({ happenedOn })
    expect(await ages()).toEqual(['3 months, 2 days old', '1 week, 3 days old', 'Day of birth', 'Before birth'])
    await app.settings({ birthDate: '2026-01-30' })
    expect((await ages()).at(-1), 'ages follow a corrected birth date').toBe('Day of birth')
  })

  test('test_without_a_birth_date_no_age_is_claimed', async () => {
    await app.settings({ dueDate: '2026-03-01' })
    await add()
    // The Python app left the line empty; here there is none.
    expect(await ages()).toEqual([])
    expect((await app.page('/memories')).text).toContain('Add a birth date in')
  })

  test('test_edit_changes_only_that_memory', async () => {
    await add({ title: 'One', milestoneId: MOVEMENT })
    await add({ title: 'Two' })
    await app.page('/memories/1/edit')
    expect(field(/^Title/).value).toBe('One')
    expect(field(/^Date/).value).toBe('2026-03-10')
    expect(field(/^Milestone/).value).toBe(MOVEMENT)
    const answer = await edit(1, { title: 'Changed', happenedOn: '2026-03-11', note: 'New note', milestoneId: '' })
    expect(answer.status).toBe(200)
    expect(rows()).toEqual([
      [1, 'Changed', '2026-03-11', 'New note', null],
      [2, 'Two', '2026-03-10', '', null],
    ])
  })

  test('test_deleting_needs_confirmation', async () => {
    await add({ title: 'One' })
    await add({ title: 'Two' })
    const page = await app.page('/memories/2/delete')
    expect(page.text).toContain('Delete this memory?')
    expect(page.text).toContain('Two')
    // From the list, "Delete" leads to that question, and to nothing else.
    await app.page('/memories')
    const link = screen.getByRole('link', { name: 'Delete Two' })
    expect(link.getAttribute('href')).toBe('/memories/2/delete')
    fireEvent.click(link)
    const confirm = await screen.findByRole('button', { name: 'Delete memory' })
    expect(rows(), 'nothing is deleted before the confirmation').toHaveLength(2)

    fireEvent.click(confirm)
    expect(await screen.findByText('Memory deleted.')).toBeTruthy()
    expect(rows().map((row) => row[1])).toEqual(['One'])
    await add({ title: 'Three' })
    expect((await app.ask('DELETE', '/api/memories/2')).status).toBe(404)
    expect(rows().map((row) => row[1]), 'an id is never reused').toEqual(['One', 'Three'])
  })

  test('test_bad_input_is_refused_and_nothing_is_changed', async () => {
    await add({ title: 'Kept', note: 'Kept note' })
    const before = rows()
    for (const fields of [
      { ...FIRST, title: '  ' },
      { ...FIRST, title: 'x'.repeat(121) },
      { ...FIRST, note: 'x'.repeat(5001) },
      { ...FIRST, happenedOn: '' },
      { ...FIRST, happenedOn: '2026-02-30' },
      { ...FIRST, happenedOn: '20260301' },
      { ...FIRST, happenedOn: addDays(TODAY, 1) },
      { ...FIRST, milestoneId: 'no-such-milestone' },
      { title: 'Only a title' },
      {},
    ]) {
      expect((await post(fields)).status, JSON.stringify(fields)).toBe(400)
      expect((await edit(1, fields)).status, JSON.stringify(fields)).toBe(400)
    }
    expect(rows()).toEqual(before)
  })

  test('test_a_refused_form_keeps_what_was_typed', async () => {
    await app.page('/memories/new')
    fireEvent.change(field(/^Date/), { target: { value: '2026-03-10' } })
    fireEvent.change(field(/^Note/), { target: { value: 'Long story' } })
    fireEvent.change(field(/^Milestone/), { target: { value: LANGUAGE } })
    fireEvent.submit(document.querySelector('form')!)
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Give the memory a title.'))
    expect(field(/^Note/).value).toBe('Long story')
    expect(field(/^Milestone/).value).toBe(LANGUAGE)
    expect(rows()).toEqual([])
  })

  test('test_text_is_escaped_everywhere', async () => {
    await add({ title: '<b>$title</b>', note: '</textarea><i>' })
    for (const address of ['/memories', '/memories/1/edit', '/memories/1/delete']) {
      const page = await app.page(address)
      // On the form the title is in a field, as an attribute, where "<" need not be escaped.
      if (address.endsWith('edit')) expect(field(/^Title/).value).toBe('<b>$title</b>')
      else expect(page.html, address).toContain('&lt;b&gt;$title&lt;/b&gt;')
      expect(document.querySelector('b'), address).toBeNull()
      expect(document.querySelector('i'), address).toBeNull()
      if (!address.endsWith('edit')) expect(page.html, address).not.toMatch(/<[bi]>/)
    }
  })

  test('test_unknown_memories_are_not_found', async () => {
    for (const address of ['/memories/9/edit', '/memories/x/edit', '/memories/9/delete']) {
      // The page is part of the app here, so it is the page that says so.
      expect((await app.page(address)).text, address).toContain('That memory no longer exists.')
      expect(document.querySelector('form'), address).toBeNull()
    }
    expect((await edit(9, FIRST)).status).toBe(404)
    expect((await edit('x', FIRST)).status).toBe(404)
    expect((await app.ask('DELETE', '/api/memories/9')).status).toBe(404)
  })

  test('test_a_milestone_that_left_the_content_keeps_its_link', async () => {
    await add({ milestoneId: MOVEMENT })
    await app.useNothing()
    expect((await app.get<MemoriesAnswer>('/api/memories')).entries).toHaveLength(1)
    expect((await app.page('/memories')).text).toContain('First roll')
    await app.page('/memories/1/edit')
    expect(field(/^Milestone/).value).toBe(MOVEMENT)
    expect((await edit(1, { ...FIRST, title: 'Renamed', milestoneId: MOVEMENT })).status).toBe(200)
    expect(rows()[0]![4]).toBe(MOVEMENT)
  })
})

describe('MemoriesMigrationTest', () => {
  test('test_a_database_from_before_this_screen_is_upgraded_and_keeps_its_profile', async () => {
    const dataDir = path.join(tempFolder(), 'data')
    mkdirSync(dataDir)
    const old = openDatabase(path.join(dataDir, 'app.db'))
    migrate(old, [{ name: CORE_FEATURE, migrations: coreMigrations }])
    old.exec("INSERT INTO profile (id, name) VALUES (1, 'Sam')")
    old.close()
    const { ask, context } = await openApp(dataDir)
    expect((await ask('GET', '/api/memories')).status).toBe(200)
    expect(context.db.prepare('SELECT name FROM profile').all().map((row) => row.name)).toEqual(['Sam'])
    expect(context.db.prepare('SELECT count(*) AS n FROM memories_entry').get()!.n).toBe(0)
  })
})
