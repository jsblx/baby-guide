import { existsSync } from 'node:fs'
import { isPreview } from '../../server/preview-settings.ts'
import { SITES } from '../../update/sources.ts'
import { fakeWeb, PREVIEW_PAGES, PREVIEW_SITES } from './update-pages.ts'

// Loaded before a command that fetches by itself, the preview (start-commands.test.tsx) or
// scripts/update.ts (data-folder.test.ts): made-up pages stand in for the official sources. They come only once the file STAND_IN_GO is there.

const { STAND_IN_GO } = process.env
// What the command starts first, to install and build, has no preview settings.
const isUpdate = process.argv[1]?.endsWith('scripts/update.ts')
if (STAND_IN_GO && (isUpdate || isPreview(process.env))) {
  SITES.splice(0, SITES.length, ...PREVIEW_SITES)
  const { send } = fakeWeb(PREVIEW_PAGES)
  const { setTimeout } = globalThis
  // Without the pauses between two pages, of 5 seconds.
  globalThis.setTimeout = Object.assign(
    (work: () => void, wait?: number) => setTimeout(work, wait === 5000 ? 0 : wait),
    setTimeout,
  )
  globalThis.fetch = async (address) => {
    while (!existsSync(STAND_IN_GO)) await new Promise<void>((resolve) => setTimeout(resolve, 50))
    const { status, headers, body } = await send(address as string)
    return new Response(status === 200 ? Buffer.from(body) : null, { status, headers })
  }
}
