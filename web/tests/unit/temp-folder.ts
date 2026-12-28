import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { onTestFinished } from 'vitest'

/** A folder of its own for one test. */
export function tempFolder(): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'web-test-'))
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }))
  return folder
}
