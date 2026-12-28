import { cpSync, existsSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test } from 'vitest'
import { EXAMPLE_NAME } from '../../server/examples.ts'
import { APP_NAME } from '../../shared/config.ts'
import type { ProfileAnswer } from '../../shared/profile.ts'
import { project } from './project.ts'
import { freePort, raw } from './real-server.ts'
import { tempFolder } from './temp-folder.ts'

// The command the owner's computer starts a preview with: "python3 -m app" in the project's top folder.

const launcher = path.resolve(import.meta.dirname, '../../../app.py')
const CODE = 'test-code-42'

test('python3 -m app starts the preview, with made-up data, on this computer only', { timeout: 60_000 }, async () => {
  const { copy, top, home, run } = project()
  // Not there, the command says what it said when the preview kept crashing.
  if (existsSync(launcher)) cpSync(launcher, path.join(top, 'app.py'))
  const port = await freePort()
  const real = path.join(tempFolder(), 'real')
  const listening = pathToFileURL(path.join(copy, 'tests/unit/stand-in-sources.ts')).href
  const { until, output } = run('exec python3 -m app', {
    PORT: String(port),
    PREVIEW_CODE: CODE,
    // Nothing from outside may turn the preview into a start with real data.
    PREVIEW: '0',
    APP_DATA_DIR: real,
    // Made-up pages for the official sources; they never come, as STAND_IN_GO is not made.
    NODE_OPTIONS: `--import=${listening}`,
    STAND_IN_GO: path.join(top, 'go'),
  })
  const line = await until('it was running', () => /^.* is running at .*$/m.exec(output())?.[0])
  expect(line).toBe(`${APP_NAME} is running at http://127.0.0.1:${port}`)

  expect((await raw(port, '/api/profile')).status).toBe(401)
  const { cookie } = await raw(port, '/', { method: 'POST', body: `code=${CODE}` })
  const profile = await raw(port, '/api/profile', { headers: { Cookie: cookie } })
  expect((JSON.parse(profile.body) as ProfileAnswer).name).toBe(EXAMPLE_NAME)
  expect(existsSync(path.join(home, 'preview-data/app.db'))).toBe(true)
  expect(existsSync(real)).toBe(false)
})
