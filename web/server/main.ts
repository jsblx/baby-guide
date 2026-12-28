import { isPreview } from './preview-settings.ts'
import { HELP, start } from './start.ts'

const args = process.argv.slice(2)
if (args.includes('--help') && !isPreview(process.env)) {
  console.log(HELP)
  process.exit()
}
await start(args).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
