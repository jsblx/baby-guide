import path from 'node:path'
import { parseArgs } from 'node:util'

/**
 * Fetches the information from the health sources into the data folder (update/run.ts):
 *
 *     node web/scripts/update.ts [--data-dir FOLDER]
 *
 * The folder is the app's own, or APP_DATA_DIR. It ends with an error if a source was not refreshed.
 */

process.once('SIGINT', () => {
  // The file is swapped in whole, in one step, so it is never half written.
  console.log('Stopped. The content was not changed.')
  process.exit(1)
})

try {
  const { values } = parseArgs({
    options: { 'data-dir': { type: 'string', default: process.env.APP_DATA_DIR }, help: { type: 'boolean' } },
  })
  if (values.help) {
    console.log('Fetch milestones, activities and video links from public health pages.\n')
    console.log("Options:\n  --data-dir FOLDER  the app's data folder (default: APP_DATA_DIR, or else the app's own)")
    process.exit()
  }
  // Not at the top: the packages may not be there yet.
  const { defaultDataDir } = await import('../server/start.ts')
  const { update } = await import('../update/run.ts')
  process.exit((await update(path.resolve(values['data-dir'] || defaultDataDir))) ? 0 : 1)
} catch (error) {
  const isMissing = error instanceof Error && 'code' in error && error.code === 'ERR_MODULE_NOT_FOUND'
  if (isMissing) console.error('The app is not installed yet. Run "node web/scripts/start.ts" once, then try again.')
  else console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}
