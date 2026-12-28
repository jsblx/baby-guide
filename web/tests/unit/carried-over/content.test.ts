import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { contentDir, ContentError, loadContent } from '../../../server/content.ts'
import { defaultDataDir } from '../../../server/start.ts'
import { includesAge } from '../../../shared/content.ts'
import { tempFolder } from '../temp-folder.ts'

const SAMPLES = path.resolve(import.meta.dirname, '../../samples')
const SOURCE = { name: 'A source', url: 'https://example.org/a', fetched: '2025-03-14' }
const MILESTONE = { id: 'm', title: 'T', area: 'movement', age_months: { from: 1, to: 2 }, source: SOURCE }
const ACTIVITY = { id: 'a', title: 'T', age_months: { from: 0, to: 0 }, steps: ['One'], source: SOURCE }

function load(files: Record<string, object>) {
  const folder = tempFolder()
  for (const [name, data] of Object.entries(files)) writeFileSync(path.join(folder, `${name}.json`), JSON.stringify(data))
  return loadContent(folder)
}

/** The ContentError that this ends with. */
function refused(files: Record<string, object>): string {
  try {
    load(files)
  } catch (error) {
    expect(error).toBeInstanceOf(ContentError)
    return (error as ContentError).message
  }
  throw new Error('It was loaded.')
}

describe('ContentTest', () => {
  test('test_the_app_ships_links_and_no_text_to_show_as_fact', () => {
    const content = loadContent(contentDir)
    expect([content.milestones, content.activities, content.notes]).toEqual([[], [], []])
    expect(content.links.length).toBeGreaterThan(0)
  })

  test('test_the_samples_load_and_are_labelled', () => {
    const content = loadContent(SAMPLES)
    expect(content.milestones.length).toBeGreaterThan(0)
    expect(content.activities.length).toBeGreaterThan(0)
    for (const item of [...content.milestones, ...content.activities]) {
      expect(item.sample, item.id).toBe(true)
      expect(item.title).toContain('Sample placeholder')
      expect(item.source.name).toContain('not a real source')
      expect(item.source.url).toContain('example.com')
    }
  })

  test('test_every_content_file_in_the_repository_is_valid', () => {
    // As the app starts: what it ships, and what was fetched here, if anything was.
    loadContent(contentDir, path.join(defaultDataDir, 'content'))
  })

  test('test_items_keep_their_fields', () => {
    const content = load({ one: { format: 1, milestones: [MILESTONE], activities: [ACTIVITY] } })
    const [milestone, activity] = [content.milestones[0]!, content.activities[0]!]
    expect([milestone.area, milestone.age.start, milestone.age.end]).toEqual(['movement', 1, 2])
    expect(includesAge(milestone.age, 2)).toBe(true)
    expect(includesAge(milestone.age, 3)).toBe(false)
    expect(milestone.source.fetched).toBe('2025-03-14')
    expect([activity.steps, activity.videoUrl, activity.area]).toEqual([['One'], undefined, undefined])
  })

  test('test_broken_items_are_refused', () => {
    const { source, ...unsourced } = MILESTONE
    expect(source).toBe(SOURCE)
    const broken = {
      milestones: [
        unsourced,
        { ...MILESTONE, source: { name: 'A', url: 'https://example.org' } },
        { ...MILESTONE, source: { ...SOURCE, url: 'javascript:alert(1)' } },
        { ...MILESTONE, source: { ...SOURCE, fetched: 'yesterday' } },
        { ...MILESTONE, area: 'flying' },
        { ...MILESTONE, age_months: { from: 3, to: 2 } },
        { ...MILESTONE, titel: 'typo' },
      ],
      activities: [
        { ...ACTIVITY, steps: [] },
        { ...ACTIVITY, video_url: 'data:text/html,x' },
      ],
    }
    for (const [kind, items] of Object.entries(broken)) {
      for (const item of items) expect(refused({ bad: { format: 1, [kind]: [item] } }), JSON.stringify(item)).toMatch(/bad.json/)
    }
  })

  test('test_a_link_with_a_date_is_refused', () => {
    const link = { id: 'l', name: 'N', title: 'T', url: 'https://example.org/', reason: 'R' }
    expect(load({ one: { format: 1, links: [link] } }).links[0]!.title).toBe('T')
    expect(refused({ links: { format: 1, links: [{ ...link, checked: '2025-03-14' }] } })).toMatch(/links.json, .*unknown checked/)
  })

  test('test_ids_are_unique_across_files', () => {
    const data = { format: 1, milestones: [MILESTONE] }
    expect(refused({ one: data, two: data })).toMatch(/already used in one.json/)
  })
})
