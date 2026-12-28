// @vitest-environment jsdom
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { cleanup } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import Milestones from '../../app/screens/milestones/page.tsx'
import Now from '../../app/screens/now/page.tsx'
import { addMonths, today } from '../../shared/dates.ts'
import { activity, milestone, note, openWith, showPage } from './open-page.tsx'

// Runs the Python app itself, so it needs python3.
const SHOW = `
import json, sys
from app.application import App
app = App(sys.argv[1])
print(json.dumps([app.handle("GET", page).body.decode() for page in ("/now", "/milestones")]))
`

const terms = { attribution: 'By N', licence: 'Some licence', licence_url: 'https://example.org/l', note: 'For England' }
const CONTENT = {
  milestones: [
    milestone('a', 0, 1), milestone('b', 4, 6, { description: 'Longer', age_label: 'By 6 months' }), milestone('c', 4, 6, { sample: true }),
    ...[1, 2, 3, 4, 5, 6].map((n) => milestone(`d${n}`, 5, 6, { area: 'social' })), milestone('e', 9, 12), milestone('f', 9, 12),
  ],
  activities: [1, 2, 3, 4].map((n) => activity(`i${n}`, 0, 6, n === 4 ? { video_url: 'https://example.org/v' } : { description: 'More' })),
  notes: [note('n', 0, 12, 'Text', ['One', 'Two']), note('o', 24, 36, 'Later')].map((item) => ({ ...item, source: { ...item.source, ...terms } })),
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

/** What is read on a page, without the white space, and where its links go. */
const read = (main: Element) => ({
  text: main.textContent.replace(/\s+/g, ''),
  links: [...main.querySelectorAll('a')].map((link) => link.getAttribute('href')!.replace(/^\/#/, '#')),
  buttons: [...main.querySelectorAll('button')].map((button) => button.getAttribute('aria-label')),
  ids: [...main.querySelectorAll('[id]')].map(({ id }) => id),
})

test.each([null, 0, 2, 5, 30, 40])('both screens say the same as in the Python app, at %s months', async (months) => {
  const first = await openWith({ ...CONTENT, milestones: [...CONTENT.milestones, milestone('gone', 0, 3)] })
  await first.saveProfile({ name: 'Zoë <3', birthDate: months === null ? null : addMonths(today(), -months), dueDate: null })
  for (const id of ['b', 'e', 'gone']) await first.tick(id)
  first.context.db.exec("INSERT INTO milestones_tick (milestone_id, ticked_on) VALUES ('d1', '2026-03-09'), ('older', '2026-03-08')")
  first.context.db.close()

  const { ask } = await openWith(CONTENT, first.dataDir, { today })
  const shown = []
  for (const Page of [Now, Milestones]) shown.push(read((await showPage(Page, ask)).container))
  const pages = JSON.parse(
    execFileSync('python3', ['-c', SHOW, first.dataDir], {
      cwd: path.resolve(import.meta.dirname, '../../..'),
      encoding: 'utf8',
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
    }),
  ) as string[]
  const wanted = pages.map((page) => read(new DOMParser().parseFromString(page, 'text/html').querySelector('main')!))
  expect(shown).toEqual(wanted)
})
