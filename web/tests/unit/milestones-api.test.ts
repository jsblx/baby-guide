import { expect, test } from 'vitest'
import { addExamples } from '../../server/examples.ts'
import type { Ticks } from '../../shared/milestones.ts'
import { milestone, openWith } from './open-page.tsx'
import { TODAY } from './test-app.ts'

const ITEMS = [milestone('c', 7, 9), milestone('a', 0, 3), milestone('b', 4, 6)]
const TICKS = '/api/milestones/ticks'

test('a tick keeps its first date, also through a restart', async () => {
  const first = await openWith({ milestones: ITEMS }, undefined, { today: () => '2026-03-09' })
  expect(await first.get(TICKS)).toEqual({ listed: [], gone: [] })
  expect(await (await first.tick('b')).json()).toEqual({ listed: [{ id: 'b', tickedOn: '2026-03-09' }], gone: [] })
  first.context.db.close()

  const later = await openWith({ milestones: ITEMS }, first.dataDir)
  // Nor does another profile change it.
  expect((await later.born(8)).status).toBe(200)
  await later.tick('b')
  await later.tick('a')
  const listed = [{ id: 'b', tickedOn: '2026-03-09' }, { id: 'a', tickedOn: TODAY }]
  expect(await later.get(TICKS)).toEqual({ listed, gone: [] })
})

test('unticking removes only that tick', async () => {
  const { tick, post } = await openWith({ milestones: ITEMS })
  await tick('a')
  await tick('b')
  for (const _ of [1, 2]) {
    void _
    const answer = await post('/api/milestones/untick', { id: 'a' })
    expect(await answer.json()).toEqual({ listed: [{ id: 'b', tickedOn: TODAY }], gone: [] })
  }
})

test('unknown milestones are refused and change nothing', async () => {
  const { tick, post, ask, get } = await openWith({ milestones: ITEMS })
  await tick('a')
  for (const action of ['tick', 'untick']) {
    for (const body of [{ id: 'nope' }, { id: 'constructor' }, { id: ['a'] }, {}]) {
      expect((await post(`/api/milestones/${action}`, body)).status).toBe(404)
    }
    expect((await ask('POST', `/api/milestones/${action}`, {}, 'not json')).status).toBe(404)
    expect((await ask('GET', `/api/milestones/${action}`)).status).toBe(404)
  }
  expect((await get<Ticks>(TICKS)).listed).toEqual([{ id: 'a', tickedOn: TODAY }])
})

test('a tick whose milestone has gone keeps its title and source, and comes back with it', async () => {
  const terms = { attribution: 'By B', licence: 'L', licence_url: 'https://example.org/l', note: 'N' }
  const b = milestone('b', 4, 6)
  const items = [ITEMS[1]!, { ...b, source: { ...b.source, ...terms } }]
  const first = await openWith({ milestones: items })
  await first.tick('b')
  const second = await openWith({ milestones: [ITEMS[1]!] }, first.dataDir)
  const source = { ...b.source, attribution: 'By B', licence: 'L', licenceUrl: 'https://example.org/l', note: 'N' }
  expect(await second.get(TICKS)).toEqual({ listed: [], gone: [{ id: 'b', tickedOn: TODAY, title: 'Title b', source }] })
  const third = await openWith({ milestones: items }, first.dataDir)
  expect(await third.get(TICKS)).toEqual({ listed: [{ id: 'b', tickedOn: TODAY }], gone: [] })
})

test('a tick from before the wording was kept learns it while the milestone is listed', async () => {
  const first = await openWith({ milestones: ITEMS })
  first.context.db.exec(`INSERT INTO milestones_tick (milestone_id, ticked_on, title) VALUES
    ('a', '2026-03-09', NULL), ('b', '2026-03-10', 'As it was'), ('x', '2026-03-11', NULL)`)
  await first.get(TICKS)
  const second = await openWith({ milestones: [ITEMS[0]!] }, first.dataDir)
  expect((await second.get<Ticks>(TICKS)).gone).toMatchObject([
    { id: 'a', title: 'Title a', source: { name: 'Publisher a' } },
    { id: 'b', title: 'As it was', source: { name: 'Publisher b' } },
    { id: 'x', title: null, source: null },
  ])
})

test('the preview gets up to three ticks that fit its made-up baby, and only once', async () => {
  const items = [...ITEMS, milestone('b2', 4, 6), milestone('b3', 5, 6)]
  const { context, screens, get, post } = await openWith({ milestones: items })
  addExamples(context, screens)
  const listed = [
    { id: 'a', tickedOn: '2026-11-18' },
    { id: 'b', tickedOn: '2026-12-03' },
    { id: 'b2', tickedOn: '2026-12-18' },
  ]
  expect(await get(TICKS)).toEqual({ listed, gone: [] })
  await post('/api/milestones/untick', { id: 'a' })
  addExamples(context, screens)
  expect((await get<Ticks>(TICKS)).listed).toEqual(listed.slice(1))
})
