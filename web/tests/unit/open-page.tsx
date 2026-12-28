import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import type { ComponentType } from 'react'
import { MemoryRouter } from 'react-router'
import { vi } from 'vitest'
import type { AppOptions } from '../../server/app.ts'
import { createClient } from '../../app/data/client.ts'
import { addMonths } from '../../shared/dates.ts'
import { openApp, TODAY } from './test-app.ts'
import { tempFolder } from './temp-folder.ts'

const source = (id: string) => ({ name: `Publisher ${id}`, url: `https://example.org/${id}`, fetched: '2026-12-01' })

export const milestone = (id: string, from: number, to: number, extra: object = {}) => ({
  id, title: `Title ${id}`, area: 'movement', age_months: { from, to }, source: source(id), ...extra,
})
export const activity = (id: string, from: number, to: number, extra: object = {}) => ({
  id, title: `Title ${id}`, age_months: { from, to }, steps: [`Step for ${id}`], source: source(id), ...extra,
})
export const note = (id: string, from: number, to: number, ...body: (string | string[])[]) => ({
  id, title: `Note ${id}`, age_months: { from, to }, body, source: source(id),
})

/** Words that would turn an unticked box into a verdict. */
export const VERDICTS = /\b(diagnos\w*|delay\w*|behind|late|overdue|missed|abnormal|should)\b/i
export const REASSURANCE = 'Made-up source words: every baby differs, so talk to a doctor.'

export interface TestContent {
  milestones?: object[]
  activities?: object[]
  notes?: object[]
}

/** The real server on content of the test's own. Opening the same folder again is a restart. */
export async function openWith(content: TestContent, dataDir = path.join(tempFolder(), 'data'), options: Partial<AppOptions> = {}) {
  mkdirSync(path.join(dataDir, 'content'), { recursive: true })
  writeFileSync(path.join(dataDir, 'content/test.json'), JSON.stringify({ format: 1, ...content }))
  const opened = await openApp(dataDir, options)
  const post = (address: string, body: object) =>
    opened.ask('POST', address, { 'Content-Type': 'application/json' }, JSON.stringify(body))
  return {
    ...opened,
    dataDir,
    post,
    tick: (id: string) => post('/api/milestones/tick', { id }),
    born: (months: number) =>
      opened.saveProfile({ name: 'Sam', birthDate: addMonths(TODAY, -months), dueDate: null }),
  }
}

/** Shows a page that talks to this server, and waits until it has loaded. */
export async function showPage(Page: ComponentType, ask: Awaited<ReturnType<typeof openApp>>['ask'], address = '/') {
  cleanup()
  const requests: string[] = []
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    requests.push(`${init.method} ${url}`)
    return ask(init.method!, url, init.headers as Record<string, string> | undefined, init.body as string | undefined)
  })
  const { container } = render(
    <QueryClientProvider client={createClient()}>
      <MemoryRouter initialEntries={[address]}><Page /></MemoryRouter>
    </QueryClientProvider>,
  )
  await screen.findByRole('heading', { name: 'Sources on this page' })
  return { container, requests, text: () => container.textContent }
}
