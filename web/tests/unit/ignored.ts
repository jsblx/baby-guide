import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { tempFolder } from './temp-folder.ts'

const repository = path.resolve(import.meta.dirname, '../../..')

/**
 * Whether the project's .gitignore files list this file. Asked in an empty repository with copies of
 * them: here, git answers nothing about a path behind a link, and web/node_modules may be one.
 */
export function isIgnored(file: string): boolean {
  const copy = tempFolder()
  execFileSync('git', ['init', '--quiet', copy])
  mkdirSync(path.join(copy, 'web'))
  for (const list of ['.gitignore', 'web/.gitignore']) copyFileSync(path.join(repository, list), path.join(copy, list))
  // The setting leaves out the list of whoever runs this.
  const { status, stderr } = spawnSync('git', ['-c', 'core.excludesFile=', 'check-ignore', '-q', file], { cwd: copy, encoding: 'utf8' })
  if (status !== 0 && status !== 1) throw new Error(stderr)
  return status === 0
}
