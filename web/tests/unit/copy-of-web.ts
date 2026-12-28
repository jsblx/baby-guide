import { cpSync, mkdirSync, readdirSync, symlinkSync } from 'node:fs'
import path from 'node:path'
import { tempFolder } from './temp-folder.ts'

const web = path.resolve(import.meta.dirname, '../..')
/** What is made here, and what somebody entered. */
const LEFT_OUT = ['node_modules', 'build', 'data', '.react-router', 'test-results', 'playwright-report']

/**
 * A copy of this folder, called "web", in a folder of its own: to build, start or change without
 * touching what is here. It uses the packages that are installed here.
 */
export function copyOfWeb(): string {
  const copy = path.join(tempFolder(), 'web')
  cpSync(web, copy, {
    recursive: true,
    filter: (file) => path.basename(file) !== 'node_modules' && !LEFT_OUT.includes(path.relative(web, file)),
  })
  // Each package by itself, so that what Vite keeps in node_modules/ stays in the copy.
  mkdirSync(path.join(copy, 'node_modules'))
  for (const name of readdirSync(path.join(web, 'node_modules'))) {
    if (!name.startsWith('.vite')) symlinkSync(path.join(web, 'node_modules', name), path.join(copy, 'node_modules', name))
  }
  return copy
}
