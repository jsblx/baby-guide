import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { contentDir, loadContent } from '../../server/content.ts'
import { includesAge } from '../../shared/content.ts'
import { tempFolder } from './temp-folder.ts'

const samples = path.resolve(import.meta.dirname, '../samples')
const SOURCE = { name: 'A source', url: 'https://example.org/a', fetched: '2025-03-14' }
const MILESTONE = { id: 'm', title: 'T', area: 'movement', age_months: { from: 1, to: 2 }, source: SOURCE }
const ACTIVITY = { id: 'a', title: 'T', age_months: { from: 0, to: 0 }, steps: ['One'], source: SOURCE }
const NOTE = { id: 'n', title: 'T', age_months: { from: 0, to: 9 }, body: ['Text', ['Entry']], source: SOURCE }
const LINK = { id: 'l', name: 'N', title: 'T', url: 'https://example.org/', reason: 'R' }

function load(files: Record<string, unknown>) {
  const folder = tempFolder()
  for (const [name, data] of Object.entries(files)) writeFileSync(path.join(folder, `${name}.json`), JSON.stringify(data))
  return loadContent(folder)
}

test('the app ships links and no text to show as fact', () => {
  const { links, ...rest } = loadContent(contentDir)
  expect(rest).toEqual({ milestones: [], activities: [], notes: [] })
  expect(links.length).toBeGreaterThan(0)
})

test('the samples load, are labelled and name their source, its address and the date', () => {
  const { milestones, activities } = loadContent(samples)
  expect([milestones.length, activities.length]).toEqual([2, 1])
  for (const item of [...milestones, ...activities]) {
    expect(item.sample).toBe(true)
    expect(item.title).toContain('Sample placeholder')
    expect(item.source.name).toContain('not a real source')
    expect(item.source.url).toContain('https://example.com/')
    expect(item.source.fetched).toBe('2025-03-14')
  }
})

test('items keep their fields and come youngest first', () => {
  const terms = { attribution: 'By A', licence: 'L', licence_url: 'https://example.org/l', note: 'N' }
  const younger = { ...MILESTONE, id: 'z', age_months: { from: 0, to: 9 }, age_label: 'newborn', source: { ...SOURCE, ...terms } }
  const content = load({ one: { format: 1, milestones: [MILESTONE, younger], activities: [ACTIVITY], notes: [NOTE] } })
  expect(content.milestones).toEqual([
    {
      id: 'z', title: 'T', area: 'movement', age: { start: 0, end: 9 }, ageLabel: 'newborn', sample: false, description: '',
      source: { ...SOURCE, attribution: 'By A', licence: 'L', licenceUrl: 'https://example.org/l', note: 'N' },
    },
    { id: 'm', title: 'T', area: 'movement', age: { start: 1, end: 2 }, sample: false, description: '', source: SOURCE },
  ])
  expect(content.activities[0]).toMatchObject({ steps: ['One'], source: SOURCE })
  expect(content.notes[0]).toMatchObject({ body: ['Text', ['Entry']], source: SOURCE })
  expect([1, 2, 3].map((months) => includesAge(content.milestones[1]!.age, months))).toEqual([true, true, false])
})

describe('broken files are refused, naming the file and item', () => {
  const without = (item: object, key: string) => Object.fromEntries(Object.entries(item).filter(([name]) => name !== key))
  const dated = (fetched: unknown) => ({ ...MILESTONE, source: { ...SOURCE, fetched } })
  const broken: [string, unknown, string][] = [
    ['milestones', without(MILESTONE, 'source'), 'missing source'],
    ...['name', 'url', 'fetched'].map((key): [string, unknown, string] => ['milestones', { ...MILESTONE, source: without(SOURCE, key) }, `missing ${key}`]),
    ...['activities', 'notes'].map((kind): [string, unknown, string] => [kind, without(kind === 'notes' ? NOTE : ACTIVITY, 'source'), 'missing source']),
    ['milestones', { ...MILESTONE, source: { ...SOURCE, url: 'javascript:alert(1)' } }, 'http or https'],
    ['milestones', { ...MILESTONE, source: { ...SOURCE, name: ' ' } }, 'source name must be text'],
    ['milestones', dated('yesterday'), 'fetched must be a real date'],
    ['milestones', dated('2025-02-30'), 'fetched must be a real date'],
    ['milestones', { ...MILESTONE, area: 'toString' }, 'area must be one of'],
    ['milestones', { ...MILESTONE, age_months: { from: 3, to: 2 } }, 'whole numbers'],
    ['milestones', { ...MILESTONE, titel: 'typo' }, 'unknown titel'],
    ['activities', { ...ACTIVITY, steps: [] }, 'non-empty'],
    ['activities', { ...ACTIVITY, video_url: 'data:text/html,x' }, 'http or https'],
    ['notes', { ...NOTE, body: [[]] }, 'must not be empty'],
    ['links', { ...LINK, checked: '2025-03-14' }, 'unknown checked'],
  ]
  test.each(broken)('%s %j', (kind, item, message) => {
    expect(() => load({ bad: { format: 1, [kind]: [item] } })).toThrow(`bad.json, ${kind}[0]: `)
    expect(() => load({ bad: { format: 1, [kind]: [item] } })).toThrow(message)
  })

  test('other mistakes', () => {
    expect(() => load({ bad: { format: 2 } })).toThrow('bad.json: format must be 1')
    expect(() => load({ bad: [] })).toThrow('bad.json: expected an object')
    const data = { format: 1, milestones: [MILESTONE] }
    expect(() => load({ one: data, two: data })).toThrow('two.json, milestones[0]: id "m" is already used in one.json')
  })
})
