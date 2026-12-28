import { readdirSync } from 'node:fs'
import path from 'node:path'
import { index, route, type RouteConfig } from '@react-router/dev/routes'

// Finds the pages by their file names, so a new one needs no edit here ("pnpm dev" must be started
// again). In app/screens/memories/: page.tsx is /memories, page.new.tsx is /memories/new and
// page.$id.edit.tsx is /memories/:id/edit.
const files = readdirSync(path.resolve(import.meta.dirname, 'screens'), { recursive: true, encoding: 'utf8' }).sort()

const pages = files.flatMap((file) => {
  const [, screen, rest] = /^([^/\\]+)[/\\]page((?:\.[$\w-]+)*)\.tsx$/.exec(file) ?? []
  if (!screen) return []
  const address = rest!.split('.').map((piece) => piece.replace('$', ':')).join('/')
  return [route(screen + address, `screens/${file}`)]
})

export default [index('home.tsx'), ...pages, route('*', 'not-found.tsx')] satisfies RouteConfig
