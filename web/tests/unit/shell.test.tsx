// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { Shell } from '../../app/components/Shell.tsx'
import { Sources } from '../../app/components/Sources.tsx'
import { createClient } from '../../app/data/client.ts'
import Settings from '../../app/screens/settings/page.tsx'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('the bottom bar has the four screens in order and marks the current one', () => {
  render(<MemoryRouter initialEntries={['/memories/3/edit']}><Shell /></MemoryRouter>)
  const bar = screen.getByRole('navigation', { name: 'Screens' })
  expect([...bar.querySelectorAll('a')].map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
    ['Now', '/now'],
    ['Milestones', '/milestones'],
    ['Memories', '/memories'],
    ['Ideas', '/ideas'],
  ])
  expect(screen.getByRole('link', { current: 'page' }).textContent).toBe('Memories')
  expect(screen.getByRole('link', { name: 'Settings' }).getAttribute('href')).toBe('/settings')
})

// tests/test_shell.py: test_pages_are_set_up_for_phones_and_dark_mode (the viewport: tests/e2e/shell.spec.ts)
test('the styles know dark mode and keep clear of the edges of a phone', () => {
  const styles = readFileSync(path.resolve(import.meta.dirname, '../../app/styles/global.css'), 'utf8')
  expect(styles).toContain('prefers-color-scheme: dark')
  expect(styles).toMatch(/\.bottom-bar \{[^}]*safe-area-inset-bottom/)
})

test('sources are listed once, with name, address and date', () => {
  const source = { name: 'A source', url: 'https://www.example.org/page?x=1', fetched: '2025-03-14', licence: 'Some licence' }
  render(<Sources cited={[source, { ...source }]} />)
  const entries = screen.getAllByRole('listitem')
  expect(entries.map((entry) => entry.textContent)).toEqual(['A source (example.org/page), fetched 14 March 2025'])
  expect(screen.getByRole('link', { name: 'A source' }).getAttribute('href')).toBe(source.url)
  expect(screen.getByText(/Some licence\./)).toBeTruthy()
  cleanup()
  render(<Sources cited={[]} />)
  expect(screen.getByText('Nothing on this page comes from a health source.')).toBeTruthy()
})

test('a refused save says why and keeps what was typed', async () => {
  const saved = { name: 'Sam', birthDate: null, dueDate: null, age: null }
  const fetchStub = vi.fn((_: string, init: RequestInit) =>
    Promise.resolve(init.method === 'PUT' ? Response.json({ error: 'Not like this.' }, { status: 400 }) : Response.json(saved)),
  )
  vi.stubGlobal('fetch', fetchStub)
  render(<QueryClientProvider client={createClient()}><Settings /></QueryClientProvider>)
  const name = await screen.findByLabelText<HTMLInputElement>(/Baby's name/)
  expect(name.value).toBe('Sam')
  fireEvent.change(name, { target: { value: 'Typed' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect((await screen.findByRole('alert')).textContent).toBe('Not like this.')
  expect(name.value).toBe('Typed')
  expect(screen.queryByText('Saved.')).toBeNull()
  expect(JSON.parse(fetchStub.mock.calls.at(-1)![1].body as string)).toEqual({ name: 'Typed', birthDate: null, dueDate: null })
})
