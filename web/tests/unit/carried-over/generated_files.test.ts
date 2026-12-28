import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { isIgnored } from '../ignored.ts'

// Builds and test runs rewrite their output, so none of it may be in the repository. .gitignore alone
// does not ensure that: it has no effect on a file that is already tracked.

const repository = path.resolve(import.meta.dirname, '../../../..')
const GENERATED = ['web/build', 'web/.react-router', 'web/test-results', 'web/playwright-report', 'web/node_modules']

describe('GeneratedFilesTest', () => {
  // A copy without its git history has no tracked files.
  test.skipIf(!existsSync(path.join(repository, '.git')))('test_no_tracked_file_is_one_that_gitignore_lists', () => {
    const listed = ['ls-files', '-z', '--cached', '--ignored', '--exclude-per-directory=.gitignore']
    const { status, stdout, stderr } = spawnSync('git', listed, { cwd: repository, encoding: 'utf8' })
    expect(status, stderr).toBe(0)
    expect(stdout.split('\0').filter(Boolean), 'take these out with: git rm -r --cached').toEqual([])
  })

  test('test_gitignore_lists_every_generated_folder', () => {
    for (const folder of GENERATED) expect(isIgnored(`${folder}/file`), folder).toBe(true)
  })
})
